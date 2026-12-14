import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Recording-purge cron — this cron IRREVERSIBLY deletes call-recording audio, and it had ZERO tests.
 * Two properties must never regress:
 *   1. The CRON_SECRET auth gate (an open purge endpoint would let anyone delete recordings).
 *   2. The MALFORMED-POINTER GUARD (the "false-ok" prevention): `remove()` on an unrecognized path returns
 *      no error, so a naive purge would null the pointer + count it purged while the audio survives forever
 *      unreferenced. The cron must REFUSE to touch a row whose pointer it doesn't recognize, flag it
 *      `malformed`, and never attempt the delete. These tests lock exactly that.
 */

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { GET } from "@/app/api/coach/sales-session/recording-purge-cron/route";
import { createAdminClient } from "@/lib/supabase/admin";
import { ASSETS_BUCKET } from "@/lib/storage/assets";

const OLD = process.env.CRON_SECRET;

function reqWith(auth?: string) {
  return { headers: { get: (k: string) => (k === "authorization" ? auth ?? null : null) } } as never;
}

// Admin mock: the coaching_sessions select chain resolves to `rows`; storage.remove records its calls;
// the update chain resolves cleanly. `.update()` returns a distinct object so the select-chain `.eq`
// (chainable) and the update-chain `.eq` (terminal) don't collide.
// N recordings for ONE rep, newest-first (i=0 newest). The OLDEST is 100 days old, so it is outside D14's 90-day
// default (decided 2026-11-23) and purge-eligible; the rest are seconds apart and kept.
function repRows(n: number, opts: { malformedOldest?: boolean } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: `s${i + 1}`,
    company_id: "company",
    agent_id: "a1",
    audio_asset_url:
      opts.malformedOldest && i === n - 1 ? "https://external.example/orphan.mp3" : `${ASSETS_BUCKET}/company/s${i + 1}.webm`,
    created_at: new Date(Date.now() - (i === n - 1 ? 100 * 86_400_000 : i * 1000)).toISOString(),
  }));
}
function adminWith(rows: unknown[], opts: { removeError?: { message: string } } = {}) {
  const removeCalls: string[][] = [];
  const b: Record<string, unknown> = {};
  b.select = () => b;
  b.not = () => b;
  b.eq = () => b;
  b.lt = () => b;
  b.order = () => b;
  // fetchAllPaged calls .range(from,to); return the rows on the first page only.
  b.range = (from: number) => Promise.resolve(from === 0 ? { data: rows, error: null } : { data: [], error: null });
  b.limit = () => Promise.resolve({ data: rows, error: null });
  b.list = () => Promise.resolve({ data: [], error: null }); // chunk-cleanup list (best-effort; no chunks here)
  b.in = () => b; // the pre-delete re-check (review 2026-12-14): every row is still unsaved
  // The pointer clear is .update().eq(id).eq(pointer), awaited.
  b.update = () => {
    const u: Record<string, unknown> = {};
    u.eq = () => u;
    u.then = (resolve: (v: unknown) => unknown) => resolve({ error: null });
    return u;
  };
  // Library calls keep their recording (F33.2): no library items in these fixtures.
  const none: Record<string, unknown> = {};
  none.select = () => none;
  none.in = () => none;
  none.order = () => none;
  none.range = () => Promise.resolve({ data: [], error: null });
  const admin = {
    // Since 2026-12-08 the default keeps every recording (D14 revised), so these mechanics run under a company that
    // chose "keep the last 20": s21, the oldest, is the one beyond it.
    from: (table?: string) =>
      table === "library_items" || table === "library_item_removals"
        ? none
        : table === "company_recording_settings"
          ? { select: () => ({ order: () => ({ range: (from: number) => Promise.resolve({ data: from === 0 ? [{ id: 1, company_id: "company", keep_last_per_rep: 20 }] : [], error: null }) }) }) }
          : b,
    storage: {
      from: () => ({
        remove: (paths: string[]) => {
          removeCalls.push(paths);
          return Promise.resolve({ error: opts.removeError ?? null });
        },
        list: () => Promise.resolve({ data: [], error: null }), // chunk-cleanup list (no chunks in these fixtures)
      }),
    },
  };
  return { admin, removeCalls };
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  if (OLD === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = OLD;
});

describe("recording-purge-cron — auth gate", () => {
  it("503 when CRON_SECRET is unset (disabled until configured)", async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(reqWith("Bearer whatever"));
    expect(res.status).toBe(503);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("401 with a wrong/absent Bearer — no DB touched", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await GET(reqWith("Bearer nope"))).status).toBe(401);
    expect((await GET(reqWith(undefined))).status).toBe(401);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});

describe("recording-purge-cron — malformed-pointer guard (false-ok prevention)", () => {
  it("REFUSES to purge a row whose audio_asset_url isn't a recognized bucket path", async () => {
    process.env.CRON_SECRET = "s3cret";
    // The OLDEST (s21, beyond the company's 20) has an unrecognized pointer — the guard must refuse it.
    const { admin, removeCalls } = adminWith(repRows(21, { malformedOldest: true }));
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const json = await (await GET(reqWith("Bearer s3cret"))).json();
    expect(json.malformed).toBe(1); // flagged, surfaced (never swallowed)
    expect(json.purged).toBe(0); // pointer NOT nulled
    expect(removeCalls).toHaveLength(0); // never attempted a delete on an unrecognized pointer
  });

  it("purges a well-formed bucket-relative pointer: removes the bytes, then nulls the pointer", async () => {
    process.env.CRON_SECRET = "s3cret";
    // 21 recordings; s21 (oldest, beyond the company's 20) is well-formed → its bytes removed, pointer nulled.
    const { admin, removeCalls } = adminWith(repRows(21));
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const json = await (await GET(reqWith("Bearer s3cret"))).json();
    expect(json.purged).toBe(1);
    expect(json.malformed).toBe(0);
    expect(removeCalls).toEqual([["company/s21.webm"]]); // ONLY the oldest, bucket-relative path, bytes removed first
  });
});
