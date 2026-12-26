import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Theme Spotter (0424, F14.1/F14.2): a manager's question reads the customers' side of the calls the manager can open,
 * records the analysis, and stores the themes after the reply — quotes as call/line references only.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const later = vi.hoisted(() => ({ fns: [] as Array<() => Promise<void>> }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => void later.fns.push(fn) }));
vi.mock("@/lib/claude", () => ({ themeSpotterCoach: vi.fn() }));

const st = vi.hoisted(() => ({
  monthCount: 0,
  calls: [] as string[],
  lines: {} as Record<string, Array<{ seq: number; text: string }>>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  analysis: null as null | Record<string, unknown>,
  result: null as null | Record<string, unknown>,
  openable: [] as string[],
  quoteLines: [] as Array<{ session_id: string; seq: number; text: string }>,
  pcalls: { data: [] as unknown[] | null, error: null as null | { message: string } },
  prospects: [] as Array<{ id: string; account_id: string | null; status?: string }>,
  hits: [] as Array<{ id: number; session_id: string; transcript_version: number }>,
  versions: {} as Record<string, number>, // each call's current transcript version (2026-12-15)
  list: [] as Array<Record<string, unknown>>, // the analyses list read (review round 41)
}));
const caller = {
  from: (table: string) => {
    const f: Record<string, unknown> = {};
    const b: Record<string, unknown> = {};
    let sel = "";
    let win: [number, number] = [0, 1000];
    for (const m of ["in", "neq", "not", "gte", "order"]) b[m] = () => b;
    b.limit = (n: number) => ((win = [0, Math.min(n, 1000)]), b);
    b.range = (a: number, z: number) => ((win = [a, Math.min(z + 1, a + 1000)]), b);
    b.select = (cols: string) => ((sel = cols), b);
    b.eq = (k: string, v: unknown) => ((f[k] = v), b);
    b.maybeSingle = async () => ({ data: table === "theme_analyses" ? st.analysis : table === "theme_analysis_results" ? st.result : null, error: null });
    b.then = (res: (v: unknown) => unknown) => {
      if (table === "theme_analyses") return res({ count: st.monthCount, data: st.list, error: null });
      if (table === "coaching_sessions") return res({ data: (st.analysis ? st.openable : st.calls).slice(...win).map((id) => ({ id, client_label: "Acme" })), error: null });
      if (table === "remote_prospect_calls") return res(st.pcalls);
      if (table === "remote_prospects_current") return res({ data: st.prospects, error: null });
      if (table === "tracker_hits") return res({ data: st.hits, error: null });
      if (table === "coaching_transcript_segments_current" && sel === "version") return res({ data: [{ version: st.versions[String(f.session_id)] ?? 1 }], error: null });
      if (table === "coaching_transcript_segments_current")
        return res({ data: st.analysis ? st.quoteLines.filter((l) => l.session_id === f.session_id) : st.lines[String(f.session_id)] ?? [], error: null });
      return res({ data: [], error: null });
    };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => caller }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      b.insert = (row: Record<string, unknown>) => (st.inserts.push({ table, row }), b);
      b.select = () => b;
      b.maybeSingle = async () => ({ data: { id: "an-1" }, error: null });
      b.then = (res: (v: unknown) => unknown) => res({ error: null });
      return b;
    },
  }),
}));

import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { themeSpotterCoach } from "@/lib/claude";
import { GET, POST } from "../route";

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const req = (body: unknown) => new Request("http://t/api/coach/remote/themes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  later.fns = [];
  st.monthCount = 0;
  st.inserts = [];
  st.calls = ["s1", "s2"];
  st.analysis = null;
  st.result = null;
  st.openable = [];
  st.quoteLines = [];
  st.hits = [];
  st.versions = {};
  st.list = [];
  st.lines = { s1: [{ seq: 4, text: "it is too expensive for us" }], s2: [{ seq: 2, text: "ok" }, { seq: 3, text: "my partner needs to approve this first" }] };
  mock(requireSalesCoachManager).mockResolvedValue({ userId: "m1", companyId: "co1" });
});

describe("POST /api/coach/remote/themes", () => {
  it("records the calls read (customer lines of 4+ words) and stores the themes after the reply, quotes as references", async () => {
    mock(themeSpotterCoach).mockResolvedValue({ suppressed: false, text: JSON.stringify({ themes: [{ title: "Price", summary: "Costly.", quotes: [{ call: 1, seq: 4 }, { call: 2, seq: 2 }] }] }) });
    const res = await POST(req({ question: "Why do they hesitate?", days: 90 }));
    expect(res.status).toBe(202);
    expect(st.inserts[0]).toMatchObject({ table: "theme_analyses", row: { company_id: "co1", created_by: "m1", question: "Why do they hesitate?", days: 90, call_ids: ["s1", "s2"] } });
    await later.fns[0]!();
    const result = st.inserts.find((i) => i.table === "theme_analysis_results")!;
    // "ok" (2 words) wasn't shown, so {call:2, seq:2} is dropped; no words are stored, only references.
    expect(result.row).toMatchObject({ analysis_id: "an-1", company_id: "co1", status: "done", themes: [{ title: "Price", summary: "Costly.", quotes: [{ call: 1, seq: 4 }], subthemes: [] }] });
  });
  it("a tracker filter keeps only calls whose current transcript has the tracker (2026-12-15)", async () => {
    mock(themeSpotterCoach).mockResolvedValue({ suppressed: false, text: JSON.stringify({ themes: [] }) });
    // s1 was corrected to version 2 and its hit is on version 1; s2's hit is on its current version.
    st.hits = [{ id: 1, session_id: "s1", transcript_version: 1 }, { id: 2, session_id: "s2", transcript_version: 2 }];
    st.versions = { s1: 2, s2: 2 };
    const res = await POST(req({ question: "Why?", days: 30, trackerId: "a1b2c3d4-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(202);
    expect(st.inserts[0]!.row).toMatchObject({ call_ids: ["s2"] });
  });
  it("a tracker filter reads every call in the window, not just the newest 400 (review 2026-12-20)", async () => {
    mock(themeSpotterCoach).mockResolvedValue({ suppressed: false, text: JSON.stringify({ themes: [] }) });
    st.calls = Array.from({ length: 1200 }, (_, i) => `c${i}`);
    st.hits = [{ id: 1, session_id: "c1100", transcript_version: 1 }];
    st.versions = { c1100: 1 };
    st.lines = { c1100: [{ seq: 1, text: "the price is too high for us" }] };
    const res = await POST(req({ question: "Why?", days: 90, trackerId: "a1b2c3d4-0000-4000-8000-000000000001" }));
    expect(res.status).toBe(202);
    expect(st.inserts[0]!.row).toMatchObject({ call_ids: ["c1100"] });
  });
  it("an unreadable answer is recorded as unusable, never as no themes", async () => {
    mock(themeSpotterCoach).mockResolvedValue({ suppressed: false, text: "not json" });
    await POST(req({ question: "Why?", days: 30 }));
    await later.fns[0]!();
    expect(st.inserts.find((i) => i.table === "theme_analysis_results")!.row).toMatchObject({ status: "unusable", themes: [] });
  });
  it("a rep is refused; the monthly cap is a 429; calls with nothing the customer said are a 400", async () => {
    mock(requireSalesCoachManager).mockResolvedValueOnce(null);
    expect((await POST(req({ question: "Why?", days: 30 }))).status).toBe(403);
    st.monthCount = 20;
    expect((await POST(req({ question: "Why?", days: 30 }))).status).toBe(429);
    st.monthCount = 0;
    st.lines = {};
    expect((await POST(req({ question: "Why?", days: 30 }))).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});

describe("GET /api/coach/remote/themes (review round 41)", () => {
  it("each analysis says its tracker and whether the viewer started it, so a start with no answer is matched only to the viewer's own", async () => {
    st.list = [
      { id: "a1", question: "Why?", days: 90, tracker_id: "t1", created_by: "m1", call_ids: ["s1"], created_at: new Date().toISOString() },
      { id: "a2", question: "Why?", days: 90, tracker_id: null, created_by: "m2", call_ids: ["s1", "s2"], created_at: new Date().toISOString() },
    ];
    const u = "http://t/api/coach/remote/themes";
    const j = await (await GET(Object.assign(new Request(u), { nextUrl: new URL(u) }) as never)).json();
    expect(j.analyses.map((a: { id: string; trackerId: string | null; mine: boolean }) => [a.id, a.trackerId, a.mine])).toEqual([["a1", "t1", true], ["a2", null, false]]);
    expect(JSON.stringify(j)).not.toContain("m2");
  });
});

describe("GET /api/coach/remote/themes?id= (review 2026-12-02)", () => {
  const ID = "11111111-2222-3333-4444-555555555555";
  const nextReq = (u: string) => Object.assign(new Request(u), { nextUrl: new URL(u) }) as never;
  const getOne = () => GET(nextReq(`http://t/api/coach/remote/themes?id=${ID}`));
  const THEMES = [{ title: "Price", summary: "Costly.", quotes: [{ call: 1, seq: 4 }, { call: 2, seq: 3 }], subthemes: [] }];
  it("a viewer who can't open every call the analysis read sees no themes (0411's rule for briefs)", async () => {
    st.analysis = { id: ID, question: "Why?", days: 30, call_ids: ["s1", "s2"], created_at: new Date().toISOString() };
    st.result = { status: "done", themes: THEMES };
    st.openable = ["s1"];
    const j = await (await getOne()).json();
    expect(j.analysis.restricted).toBe(true);
    expect(j.themes).toEqual([]);
  });
  it("with every call open: quotes are read per call, customer lines only", async () => {
    st.analysis = { id: ID, question: "Why?", days: 30, call_ids: ["s1", "s2"], created_at: new Date().toISOString() };
    st.result = { status: "done", themes: THEMES };
    st.openable = ["s1", "s2"];
    st.quoteLines = [{ session_id: "s1", seq: 4, text: "too expensive" }, { session_id: "s2", seq: 3, text: "my partner decides" }];
    const j = await (await getOne()).json();
    expect(j.themes[0].quotes.map((q: { text: string }) => q.text)).toEqual(["too expensive", "my partner decides"]);
  });
  it("C-CS-03: each theme says how many of the calls and their accounts it came up on; an older analysis has no count", async () => {
    st.analysis = { id: ID, question: "Why?", days: 30, call_ids: ["s1", "s2", "s3", "s4"], created_at: new Date().toISOString() };
    st.result = { status: "done", themes: [{ ...THEMES[0], calls: [1, 2, 3, 9] }, { title: "Old", summary: "s", quotes: [{ call: 4, seq: 1 }], subthemes: [] }] };
    st.openable = ["s1", "s2", "s3", "s4"];
    st.pcalls = { data: [{ session_id: "s1", prospect_id: "d1" }, { session_id: "s2", prospect_id: "d2" }, { session_id: "s3", prospect_id: "d1" }, { session_id: "s4", prospect_id: "d3" }], error: null };
    st.prospects = [{ id: "d1", account_id: "a1" }, { id: "d2", account_id: "a2" }, { id: "d3", account_id: "a3" }];
    const j = await (await getOne()).json();
    expect(j.analysis.accounts).toBe(3);
    expect(j.themes[0]).toMatchObject({ calls: 3, accounts: 2 });
    expect(j.themes[1]).toMatchObject({ calls: null, accounts: null });
    st.pcalls = { data: null, error: { message: "boom" } };
    const k = await (await getOne()).json();
    expect(k.analysis.accounts).toBeNull();
    expect(k.themes[0]).toMatchObject({ calls: 3, accounts: null });
    st.pcalls = { data: [], error: null };
  });
  it("C-CI-52: each theme says how many OPEN deals it came up on, of the open deals behind the calls; a failed read is null", async () => {
    st.analysis = { id: ID, question: "Why?", days: 30, call_ids: ["s1", "s2", "s3", "s4"], created_at: new Date().toISOString() };
    st.result = { status: "done", themes: [{ ...THEMES[0], calls: [1, 2, 3] }] };
    st.openable = ["s1", "s2", "s3", "s4"];
    st.pcalls = { data: [{ session_id: "s1", prospect_id: "d1" }, { session_id: "s2", prospect_id: "d2" }, { session_id: "s3", prospect_id: "d1" }, { session_id: "s4", prospect_id: "d3" }, { session_id: "s4", prospect_id: "d4" }], error: null };
    st.prospects = [{ id: "d1", account_id: "a1", status: "open" }, { id: "d2", account_id: "a2", status: "won" }, { id: "d3", account_id: null, status: "open" }, { id: "d4", account_id: null, status: "open" }];
    const j = await (await getOne()).json();
    // Open deals behind all four calls: d1, d3, d4. The theme's calls (s1, s2, s3) reach d1 only (d2 is won).
    expect(j.analysis.openDeals).toBe(3);
    expect(j.themes[0]).toMatchObject({ calls: 3, openDeals: 1 });
    st.pcalls = { data: null, error: { message: "boom" } };
    const k = await (await getOne()).json();
    expect(k.analysis.openDeals).toBeNull();
    expect(k.themes[0].openDeals).toBeNull();
    st.pcalls = { data: [], error: null };
  });
  it("a run with no result after 10 minutes shows as not finished, not 'running' forever", async () => {
    st.analysis = { id: ID, question: "Why?", days: 30, call_ids: ["s1"], created_at: new Date(Date.now() - 11 * 60_000).toISOString() };
    st.result = null;
    expect((await (await getOne()).json()).analysis.status).toBe("failed");
  });
});
