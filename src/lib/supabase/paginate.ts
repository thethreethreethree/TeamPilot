/**
 * fetchAllPaged — fetch every row of a PostgREST query, paging past the server's default
 * 1000-row cap.
 *
 * WHY THIS EXISTS: an unbounded `.select()` is silently truncated by PostgREST at 1000 rows.
 * When the result is then aggregated in JS (counts, sums, rates), the aggregate is SILENTLY
 * WRONG on any table that has grown past 1000 matching rows — and it looks plausible, so no
 * one notices. That is the honesty-thesis failure class (a wrong number is worse than a
 * visible error), and it worsens exactly as a customer succeeds and accumulates data. The KPI
 * layer computes win-rate / deal-count / revenue from a full session read, so it must read the
 * FULL set, not the first page.
 *
 * The caller passes a FACTORY that builds a fresh query for a given `.range(from, to)` window
 * (a PostgREST builder is single-use, so it must be rebuilt per page). Pages are read until a
 * short page proves the end. It FAILS HONESTLY (throws) rather than returning a partial set as
 * if it were complete — returning the truncated rows would reintroduce the very bug this closes.
 *
 * NOTE (downstream ripple): once a set exceeds 1000 rows, any follow-up `.in("id", ids)` read
 * built from those ids carries >1000 ids and needs its own chunking + paging. This helper fixes
 * the primary aggregate read; large IN-list reads are a separate, higher-volume concern. The
 * fully-consolidated fix is a server-side aggregation RPC (does the math in SQL, fetches nothing).
 */
export async function fetchAllPaged<T>(
  makePage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  opts: { pageSize?: number; label?: string; maxRows?: number } = {},
): Promise<T[]> {
  const pageSize = opts.pageSize ?? 1000;
  const label = opts.label ?? "paged fetch";
  // Backstop so a logic error can never spin forever; generous vs. realistic KPI volumes.
  const maxRows = opts.maxRows ?? 200_000;
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await makePage(from, from + pageSize - 1);
    // The database's code rides along (review 2026-12-14), so a caller can still tell a missing column from an outage.
    if (error) throw Object.assign(new Error(`${label} failed: ${error.message}`), { code: (error as { code?: string }).code });
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < pageSize) break; // a short (or empty) page is the end
    if (all.length >= maxRows) {
      throw new Error(`${label} exceeded ${maxRows} rows — refusing to fetch unbounded; use a server-side aggregate`);
    }
  }
  return all;
}

/**
 * fetchAllPaged adapted back to Supabase's `{ data, error }` result shape.
 *
 * fetchAllPaged FAILS HONESTLY by throwing (so a truncated set can never masquerade as complete). But some call
 * sites page a read INSIDE a Promise.all, or feed a §3.4 error-combine (e.g. `chainReadError = eA ?? eB ?? …`)
 * that expects the Supabase `{ data, error }` shape. This maps the throw to `{ data: null, error }` and a success
 * to `{ data, error: null }`, so those sites keep their existing honest-error handling unchanged. The `error` is
 * always a real Error (a non-Error throw is wrapped), so a truthiness/`.message` check behaves.
 */
export async function fetchAllPagedResult<T>(
  makePage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  opts: { pageSize?: number; label?: string; maxRows?: number } = {},
): Promise<{ data: T[] | null; error: Error | null }> {
  try {
    return { data: await fetchAllPaged<T>(makePage, opts), error: null };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

/**
 * Ids per `.in()` request in fetchAllPagedIn: about 3.7 KB of URL, the size hidePhrases/dealSentiment settled on.
 *
 * THE REAL LIMIT, measured on production 2026-12-10 (docs/tbc/2026-12-10-url-limit-measured): a request fails once its
 * URL passes ~15.4 KB — 396 bare uuids pass, 400 fail; ~290 "sales_session:<uuid>" subjects. Past it the gateway answers
 * Bad Request / 414, and a caller that ignores the error reads "no rows". Any `.in()` whose list can grow with a
 * customer's data goes through this helper (or slices at this size); never chunks of 500 or 1000.
 */
export const IN_CHUNK = 100;

/**
 * fetchAllPaged over a long id list: the ids are split into IN_CHUNK groups, and each group's read is paged to its end.
 *
 * WHY (2026-12-10): the KPI routes passed EVERY session id a rep or team ever recorded into one `.in()`. Each uuid is
 * ~37 URL bytes, so a few hundred sessions make a URL the gateway refuses, and those reads end in `.catch(() => null)`,
 * so the reliance and cue figures went silently to zero exactly as a customer's history grew. The caller's `makePage`
 * receives the chunk; rows are concatenated in chunk order. Each row must belong to ONE id (a child row keyed by its
 * parent), or it would be counted once per chunk it matches. Fails honestly like fetchAllPaged.
 */
export async function fetchAllPagedIn<T>(
  ids: readonly string[],
  makePage: (
    chunk: string[],
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  opts: { pageSize?: number; label?: string; maxRows?: number; chunkSize?: number; concurrency?: number } = {},
): Promise<T[]> {
  const size = opts.chunkSize ?? IN_CHUNK;
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  const out: T[][] = new Array(chunks.length);
  const lanes = Math.max(1, opts.concurrency ?? 4);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(lanes, chunks.length) }, async () => {
      while (next < chunks.length) {
        const i = next++;
        const chunk = chunks[i] as string[];
        out[i] = await fetchAllPaged<T>((from, to) => makePage(chunk, from, to), opts);
      }
    }),
  );
  return out.flat();
}

type ReadErr = { message: string } | null;

function chunksOf(ids: readonly string[], size = IN_CHUNK): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/**
 * An exact count over a long id list: one `count: "exact", head: true` query per IN_CHUNK ids, summed. A whole
 * company's people in one `.in()` passes the ~390-id URL limit (audit 2026-12-15); counts add up across disjoint
 * chunks because each counted row belongs to one id. The first error is returned and the count is then not to be read.
 */
export async function countIn(
  ids: readonly string[],
  make: (chunk: string[]) => PromiseLike<{ count: number | null; error: ReadErr }>,
): Promise<{ count: number; error: ReadErr }> {
  let count = 0;
  for (const chunk of chunksOf(ids)) {
    const r = await make(chunk);
    if (r.error) return { count: 0, error: r.error };
    count += r.count ?? 0;
  }
  return { count, error: null };
}

/**
 * A bounded read over a long id list: each IN_CHUNK group is read with the caller's own order and `.limit(cap)`, the
 * rows are merged, put back in that order (`sort`) and cut to `cap`. With the same order and cap on every chunk, the
 * result is the rows one query would have returned: the first `cap` of all of them. The first error is returned.
 */
export async function readIn<T>(
  ids: readonly string[],
  make: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: ReadErr }>,
  opts: { cap: number; sort?: (a: T, b: T) => number },
): Promise<{ data: T[]; error: ReadErr }> {
  const all: T[] = [];
  for (const chunk of chunksOf(ids)) {
    const r = await make(chunk);
    if (r.error) return { data: [], error: r.error };
    all.push(...(r.data ?? []));
  }
  if (opts.sort) all.sort(opts.sort);
  return { data: all.slice(0, opts.cap), error: null };
}

/**
 * fetchAllPagedIn with fetchAllPagedResult's shape: `{ data, error }` instead of a throw, so a call site that already
 * branches on a read's `error` keeps that exact branch when its single `.in()` becomes chunked (audit 2026-12-16:
 * names and owner reads built from a growing id list, one `.in()` past the ~390-id URL limit).
 */
export async function fetchAllPagedInResult<T>(
  ids: readonly string[],
  makePage: (
    chunk: string[],
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  opts: { pageSize?: number; label?: string; maxRows?: number; chunkSize?: number; concurrency?: number } = {},
): Promise<{ data: T[] | null; error: Error | null }> {
  try {
    return { data: await fetchAllPagedIn<T>(ids, makePage, opts), error: null };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error(String(error)) };
  }
}
