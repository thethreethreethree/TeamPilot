import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * GET /api/coach/sales-session/recording-purge-cron — purges old un-saved call recordings (audio bytes +
 * pointer). Previously untested. Pins the CRON_SECRET auth gate (503 when unset; 401 on a wrong/absent
 * Bearer — a public endpoint that must not be triggerable by anyone) and a no-leak 500 on a query failure
 * (unlike the RCD cron, which treats a missing table as purged:0, this one surfaces a generic 500).
 * constantTimeEqual is the real primitive; createAdminClient is mocked.
 */
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
// Cross-exam round 66 (0610): the call is marked as having its audio removed before anything is removed. The mark is
// tested on its own (audioRemovedMark.round66 and the order tests); here it succeeds and is counted.
const marked = vi.hoisted(() => ({ ids: [] as string[], fail: false }));
vi.mock("@/lib/coach/v5/audioRemovedMark", () => ({
  markAudioRemoved: vi.fn(async (_db: unknown, _co: string, id: string) => {
    marked.ids.push(id);
    return marked.fail ? { ok: false, message: "down" } : { ok: true };
  }),
}));

import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const req = (authHeader?: string) =>
  ({
    headers: {
      get: (k: string) => (k.toLowerCase() === "authorization" ? (authHeader ?? null) : null),
    },
  }) as unknown as Parameters<typeof GET>[0];

// The recordings read orders by created_at then id (tie-break), so .order() chains before .range().
type RangeFn = (from: number) => Promise<unknown>;
const chainOrder = (range: RangeFn): { order: () => unknown; range: RangeFn } => ({ order: () => chainOrder(range), range });
// Count-based retention: fetchAllPaged calls .from().select().not().eq().order().order().range(from,to). Return the rows on
// the first page only (fetchAllPaged stops when a page is short). An `error` makes fetchAllPaged throw → 500.
const adminRead = (o: { data?: unknown[]; error?: unknown }) => ({
  from: () => ({
    select: () => ({
      not: () => ({
        eq: () => ({
          order: () => chainOrder(async (from: number) =>
            from === 0 ? { data: o.data ?? [], error: o.error ?? null } : { data: [], error: null }),
        }),
      }),
    }),
  }),
});
// N recordings for ONE rep, NEWEST-first (i=0 newest), seconds apart. `oldestDaysAgo` moves the OLDEST one back in time
// (D14's 90-day default only removes audio older than 90 days; a company's "last N" removes beyond its N).
const DAY = 86_400_000;
const repRows = (n: number, opts: { malformedOldest?: boolean; oldestDaysAgo?: number } = {}) =>
  Array.from({ length: n }, (_, i) => ({
    id: `s${i + 1}`,
    company_id: "co1",
    agent_id: "a1",
    audio_asset_url:
      opts.malformedOldest && i === n - 1 ? "https://example.com/full/url.mp3" : `assets-v1/co1/s${i + 1}/recording.webm`,
    created_at: new Date(
      Date.now() - (opts.oldestDaysAgo !== undefined && i === n - 1 ? opts.oldestDaysAgo * DAY : i * 1000),
    ).toISOString(),
  }));
// RSS Phase 8 (0284): the cron first reads company_recording_settings (select → order → range). `retention` is what
// that read answers: rows, a missing table (0284 not applied), or an error. Default: no rows (D14: 90 days).
type Retention = { rows?: unknown[]; missing?: boolean; error?: string };
// Library calls keep their recording (F33.2): the cron reads library_items and their removals. `library` is what
// those reads answer — default none.
type Library = { items?: Array<{ id: string; session_id: string }>; removed?: string[]; error?: string };
let library: Library = {};
const libraryRead = (rows: () => unknown[]) => ({
  select: () => ({ in: () => ({ order: () => ({ range: async (from: number) => (library.error ? { data: null, error: { message: library.error } } : { data: from === 0 ? rows() : [], error: null }) }) }) }),
});
// The pre-delete re-check (review 2026-12-14): select("id").in().eq("recording_saved", false).order().range(). Answers
// every asked id as still unsaved except those in `savedSinceRead`. The pointer clear is .update().eq(id).eq(pointer).
let savedSinceRead: string[] = [];
const recheckRead = () => {
  let asked: string[] = [];
  const b: Record<string, unknown> = {};
  b.in = (_c: string, ids: string[]) => { asked = ids; return b; };
  b.eq = () => b;
  b.order = () => b;
  b.range = async (from: number) => ({ data: from === 0 ? asked.filter((id) => !savedSinceRead.includes(id)).map((id) => ({ id })) : [], error: null });
  return b;
};
const sessionsTable = (base: Record<string, unknown>) => ({
  ...base,
  select: (cols: string) => (cols === "id" ? recheckRead() : (base.select as (c: string) => unknown)(cols)),
  update: (vals: unknown) => {
    const u = (base.update as (v: unknown) => { eq: (c: string, v: string) => unknown })(vals);
    return { eq: (c: string, val: string) => ({ eq: async () => u.eq(c, val) }) };
  },
});
const withRetention = (v: Record<string, unknown>, r: Retention = {}) => ({
  ...v,
  from: (table: string) =>
    table === "coaching_sessions"
      ? sessionsTable((v.from as (t: string) => Record<string, unknown>)(table))
      :
    table === "library_items"
      ? libraryRead(() => library.items ?? [])
      : table === "library_item_removals"
        ? libraryRead(() => (library.removed ?? []).map((item_id) => ({ item_id })))
        : table === "company_recording_settings"
      ? {
          select: () => ({
            order: () => ({
              range: async (from: number) =>
                r.missing
                  ? { data: null, error: { code: "PGRST205", message: "Could not find the table 'public.company_recording_settings' in the schema cache" } }
                  : r.error
                    ? { data: null, error: { message: r.error } }
                    : { data: from === 0 ? (r.rows ?? []) : [], error: null },
            }),
          }),
        }
      : (v.from as (t: string) => unknown)(table),
});
let retention: Retention = {};
const setAdmin = (v: unknown) =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(withRetention(v as Record<string, unknown>, retention));

const OLD = process.env.CRON_SECRET;
afterEach(() => {
  if (OLD === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = OLD;
  vi.clearAllMocks();
  retention = {};
  library = {};
  savedSinceRead = [];
});

const purgeFakeTop = (rows: unknown[], removed: string[], updated: string[]) => ({
  from: () => ({
    select: () => ({
      not: () => ({ eq: () => ({ order: () => chainOrder(async (from: number) => ({ data: from === 0 ? rows : [], error: null })) }) }),
    }),
    update: () => ({ eq: async (_c: string, val: string) => { updated.push(val); return { error: null }; } }),
  }),
  storage: {
    from: () => ({
      remove: async (paths: string[]) => { removed.push(...paths); return { error: null }; },
      list: async () => ({ data: [], error: null }),
    }),
  },
});

describe("GET /api/coach/sales-session/recording-purge-cron", () => {
  it("503 when CRON_SECRET is unset — purge stays disabled until configured", async () => {
    delete process.env.CRON_SECRET;
    expect((await GET(req("Bearer anything"))).status).toBe(503);
  });

  it("401 on a wrong or absent Bearer token", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await GET(req("Bearer wrong"))).status).toBe(401);
    expect((await GET(req(undefined))).status).toBe(401);
  });

  it("500 WITHOUT leaking when the purge query fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.CRON_SECRET = "s3cret";
    setAdmin(adminRead({ error: { message: "internal pg detail" } }));
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("internal pg detail");
  });

  it("D14 revised 2026-12-08 — the default keeps everything: no setting, 2000-day-old audio stays", async () => {
    process.env.CRON_SECRET = "s3cret";
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeFakeTop(repRows(21, { oldestDaysAgo: 2000 }), removed, updated));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.purged).toBe(0);
    expect(body.defaultRetentionDays).toBeNull();
    expect(removed).toEqual([]);
    expect(updated).toEqual([]);
  });

  it("a company's 'last 20' purges the 21st, with its chunks (the purge mechanics)", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 20 }] };
    const removed: string[] = [];
    const listed: string[] = [];
    const updated: string[] = [];
    const rows = repRows(21, { oldestDaysAgo: 91 });
    setAdmin({
      from: () => ({
        select: () => ({
          not: () => ({
            eq: () => ({
              order: () => chainOrder(async (from: number) => (from === 0 ? { data: rows, error: null } : { data: [], error: null })),
            }),
          }),
        }),
        update: () => ({ eq: async (_col: string, val: string) => { updated.push(val); return { error: null }; } }),
      }),
      storage: {
        from: () => ({
          remove: async (paths: string[]) => { removed.push(...paths); return { error: null }; },
          list: async (prefix: string) => { listed.push(prefix); return { data: [{ name: "0.webm" }], error: null }; },
        }),
      },
    });
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.purged).toBe(1); // exactly the one beyond the company's 20
    expect(removed).toContain("co1/s21/recording.webm"); // the OLDEST recording, not the recent ones
    expect(listed).toContain("co1/s21/chunks"); // its chunks cleaned up
    expect(updated).toEqual(["s21"]); // ONLY s21 nulled — s1..s20 (the kept window) are untouched
  });

  // Cross-exam round 66 (0610): the call is marked before its audio goes, and a mark that fails removes nothing.
  it("marks the purged call before removing it; a mark that can't be written leaves its audio for the next run", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 20 }] };
    marked.ids = [];
    marked.fail = false;
    let removed: string[] = [];
    let updated: string[] = [];
    setAdmin(purgeFakeTop(repRows(21, { oldestDaysAgo: 91 }), removed, updated));
    expect((await (await GET(req("Bearer s3cret"))).json()).purged).toBe(1);
    expect(marked.ids).toEqual(["s21"]);
    marked.fail = true;
    removed = [];
    updated = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    setAdmin(purgeFakeTop(repRows(21, { oldestDaysAgo: 91 }), removed, updated));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.purged).toBe(0);
    expect(removed).toEqual([]);
    expect(updated).toEqual([]);
    marked.fail = false;
  });

  // A fake that records what was removed and nulled, for the retention-setting cases.
  const purgeFake = (rows: unknown[], removed: string[], updated: string[]) => ({
    from: () => ({
      select: () => ({
        not: () => ({ eq: () => ({ order: () => chainOrder(async (from: number) => ({ data: from === 0 ? rows : [], error: null })) }) }),
      }),
      update: () => ({ eq: async (_c: string, val: string) => { updated.push(val); return { error: null }; } }),
    }),
    storage: {
      from: () => ({
        remove: async (paths: string[]) => { removed.push(...paths); return { error: null }; },
        list: async () => ({ data: [], error: null }),
      }),
    },
  });

  it("D14 default: many RECENT recordings are all kept — the default is no longer a count", async () => {
    process.env.CRON_SECRET = "s3cret";
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeFake(repRows(45, { oldestDaysAgo: 89 }), removed, updated));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.purged).toBe(0);
    expect(removed).toEqual([]);
  });

  it("a company's own setting (latest row) sets its window: keep 25 → 21 recordings purge nothing", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 5 }, { id: 2, company_id: "co1", keep_last_per_rep: 25 }] };
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeFake(repRows(21), removed, updated));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.purged).toBe(0);
    expect(removed).toEqual([]);
    expect(body.companiesWithSetting).toBe(1);
  });

  it("a SMALLER setting purges more: keep 19 → the two oldest of 21 go", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 7, company_id: "co1", keep_last_per_rep: 19 }] };
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeFake(repRows(21), removed, updated));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.purged).toBe(2);
    expect(updated.sort()).toEqual(["s20", "s21"]);
  });

  it("FAILS CLOSED: unreadable settings purge nothing (a wrong window deletes audio a company chose to keep)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.CRON_SECRET = "s3cret";
    retention = { error: "connection reset" };
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeFake(repRows(30), removed, updated));
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(500);
    expect(removed).toEqual([]);
    expect(updated).toEqual([]);
  });

  it("before 0284 is applied (no table) the default (keep everything) applies, and the response says so", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { missing: true };
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeFake(repRows(21, { oldestDaysAgo: 120 }), removed, updated));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.purged).toBe(0);
    expect(body.retentionTable).toBe("not_applied");
  });

  it("does NOT purge a pointer of an UNRECOGNIZED shape — flags it malformed, never silently orphans the audio", async () => {
    // Retention integrity: a full-URL pointer (not the `${bucket}/...` shape this cron understands) must be
    // LEFT with its pointer intact + counted `malformed`, not nulled-and-counted-purged (the false-ok write
    // that would leave the audio PII alive forever while the run reports retention ran). No storage/update
    // mock is needed — a malformed row is skipped before either call.
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 20 }] };
    // 21 recordings; the OLDEST (s21, past the company's 20) carries a full-URL pointer this cron can't verify.
    setAdmin(adminRead({ data: repRows(21, { malformedOldest: true, oldestDaysAgo: 100 }) }));
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.malformed).toBe(1);
    expect(body.purged).toBe(0);
  });

  it("500 pointers it cannot remove no longer fill the batch: the removable one behind them goes (sweep 2026-12-25)", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 20 }] };
    const at = (daysAgo: number, i = 0) => new Date(Date.now() - daysAgo * DAY - i * 1000).toISOString();
    const kept = Array.from({ length: 20 }, (_, i) => ({ id: `k${i}`, company_id: "co1", agent_id: "a1", audio_asset_url: `assets-v1/co1/k${i}/recording.webm`, created_at: at(0, i) }));
    const good = { id: "g1", company_id: "co1", agent_id: "a1", audio_asset_url: "assets-v1/co1/g1/recording.webm", created_at: at(5) };
    const outside = Array.from({ length: 500 }, (_, i) => ({ id: `x${i}`, company_id: "co1", agent_id: "a1", audio_asset_url: `https://example.com/x${i}.mp3`, created_at: at(10, i) }));
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeFakeTop([...kept, good, ...outside], removed, updated));
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(updated).toEqual(["g1"]);
    expect(removed).toContain("co1/g1/recording.webm");
    expect(body).toMatchObject({ purged: 1, malformed: 500, bounded: false });
  });

  it("transcripts only (0314): removes audio a day after transcription — never before a transcript is known", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: null, transcript_only: true }] };
    const H = 3_600_000;
    const at = (h: number) => new Date(Date.now() - h * H).toISOString();
    const rows = [
      { id: "fresh", company_id: "co1", agent_id: "a1", audio_asset_url: "assets-v1/co1/fresh/recording.webm", created_at: at(2), status: "completed" },
      { id: "done", company_id: "co1", agent_id: "a1", audio_asset_url: "assets-v1/co1/done/recording.webm", created_at: at(30), status: "completed" },
      { id: "untranscribed", company_id: "co1", agent_id: "a1", audio_asset_url: "assets-v1/co1/untranscribed/recording.webm", created_at: at(30), status: "completed" },
      { id: "checkfails", company_id: "co1", agent_id: "a1", audio_asset_url: "assets-v1/co1/checkfails/recording.webm", created_at: at(30), status: "completed" },
      { id: "live", company_id: "co1", agent_id: "a1", audio_asset_url: "assets-v1/co1/live/recording.webm", created_at: at(30), status: "active" },
    ];
    const updated: string[] = [];
    const checked: string[] = [];
    setAdmin({
      from: (table: string) =>
        table === "coaching_transcript_segments_current"
          ? {
              select: () => ({
                eq: async (_c: string, id: string) => {
                  checked.push(id);
                  if (id === "checkfails") return { count: null, error: { message: "x" } };
                  return { count: id === "untranscribed" ? 0 : 12, error: null };
                },
              }),
            }
          : {
              select: () => ({
                not: () => ({ eq: () => ({ order: () => chainOrder(async (from: number) => (from === 0 ? { data: rows, error: null } : { data: [], error: null })) }) }),
              }),
              update: () => ({ eq: async (_col: string, val: string) => { updated.push(val); return { error: null }; } }),
            },
      storage: { from: () => ({ remove: async () => ({ error: null }), list: async () => ({ data: [], error: null }) }) },
    });
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(updated).toEqual(["done"]); // only the transcribed, finished call past the day
    expect(checked.sort()).toEqual(["checkfails", "done", "untranscribed"]); // the fresh and live calls are never checked
    expect(body).toMatchObject({ purged: 1, transcriptChecks: 3, transcriptCheckErrors: 1 });
  });
});

// Gong F33.2 (gap scan 2026-11-30): a call in a library folder keeps its recording past the window.
describe("library calls keep their recording", () => {
  const purgeOldest = async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 20 }] };
    const updated: string[] = [];
    const rows = repRows(21, { oldestDaysAgo: 91 });
    setAdmin({
      from: () => ({
        select: () => ({ not: () => ({ eq: () => ({ order: () => chainOrder(async (from: number) => (from === 0 ? { data: rows, error: null } : { data: [], error: null })) }) }) }),
        update: () => ({ eq: async (_col: string, val: string) => { updated.push(val); return { error: null }; } }),
      }),
      storage: { from: () => ({ remove: async () => ({ error: null }), list: async () => ({ data: [], error: null }) }) },
    });
    const res = await GET(req("Bearer s3cret"));
    return { res, updated };
  };
  it("a call in a library folder is not purged; one removed from the library is", async () => {
    library = { items: [{ id: "li1", session_id: "s21" }] };
    expect((await purgeOldest()).updated).not.toContain("s21");
    library = { items: [{ id: "li1", session_id: "s21" }], removed: ["li1"] };
    expect((await purgeOldest()).updated).toContain("s21");
  });
  it("an unreadable library purges nothing (fail closed)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    library = { error: "down" };
    const { res, updated } = await purgeOldest();
    expect(res.status).toBe(500);
    expect(updated).toEqual([]);
  });

  // Review 2026-12-14: the candidate read can be minutes old when the delete runs.
  const purgeOne = (updErr: unknown, removed: string[], updated: string[]) => ({
    from: () => ({
      select: () => ({
        not: () => ({ eq: () => ({ order: () => chainOrder(async (from: number) => ({ data: from === 0 ? repRows(21, { oldestDaysAgo: 91 }) : [], error: null })) }) }),
      }),
      update: () => ({ eq: async (_c: string, val: string) => { updated.push(val); return { error: updErr }; } }),
    }),
    storage: {
      from: () => ({
        remove: async (paths: string[]) => { removed.push(...paths); return { error: null }; },
        list: async () => ({ data: [], error: null }),
      }),
    },
  });

  it("a recording saved while the run was working is left alone", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 20 }] };
    savedSinceRead = ["s21"];
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeOne(null, removed, updated));
    const res = await GET(req("Bearer s3cret"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(removed).toEqual([]);
    expect(updated).toEqual([]);
    expect(body.keptSinceRead).toBe(1);
  });

  it("audio removed but the pointer not cleared fails the run and is counted", async () => {
    process.env.CRON_SECRET = "s3cret";
    retention = { rows: [{ id: 1, company_id: "co1", keep_last_per_rep: 20 }] };
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const removed: string[] = [];
    const updated: string[] = [];
    setAdmin(purgeOne({ message: "update failed" }, removed, updated));
    const res = await GET(req("Bearer s3cret"));
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body).toMatchObject({ ok: false, purged: 0, pointerErrors: 1 });
    errSpy.mockRestore();
  });
});

