import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "m1", companyId: "co1" }))));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const ROW = { session_id: "s1", rep_id: "r1", transcript_version: 1, talk_ratio_time: 0.4, longest_rep_monologue_ms: 1000, longest_customer_story_ms: 0, interactivity: 5, patience_ms: 900, rep_questions_per_hour: 12, coaching_sessions: { started_at: new Date().toISOString(), context: "phone" } };
const st = vi.hoisted(() => ({ filters: [] as Array<[string, string, unknown]>, stats: null as unknown[] | null, scores: [] as unknown[], scoresError: null as null | { message: string } }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "range"]) q[m] = () => q;
      for (const m of ["eq", "gte", "in"]) q[m] = (k: string, v: unknown) => (st.filters.push([m, k, v]), q);
      q.then = (res: (v: unknown) => unknown) =>
        res({
          data: table === "profiles" ? [{ id: "r1", full_name: "Ana" }, { id: "r2", full_name: "Ben" }, { id: "r3", full_name: "Cy" }] : table === "pitch_scores_by_channel" ? (st.scoresError ? null : st.scores) : st.stats ?? [ROW],
          error: table === "pitch_scores_by_channel" ? st.scoresError : null,
        });
      return q;
    },
  }),
}));
// ?team= (F10.9 / F16.6): the scope's own rules are tested in teamScope.test.ts; here, what the route does with them.
const scope = vi.hoisted(() => ({ result: { ok: true, members: null } as { ok: true; members: Set<string> | null } | { ok: false; status: number; error: string } }));
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn(async () => scope.result) }));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRep: vi.fn(async () => true) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const cat = vi.hoisted(() => ({ map: new Map<string, string | null>() as Map<string, string | null> | null }));
vi.mock("@/lib/coach/remote/callCategoriesRead", () => ({ categoriesOf: vi.fn(async () => cat.map) }));
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { GET } from "../route";

const get = (q = "") => GET(new Request(`http://x/api/coach/remote/team-stats${q}`) as never);
beforeEach(() => {
  st.filters = [];
  st.stats = null;
  st.scores = [];
  st.scoresError = null;
  scope.result = { ok: true, members: null };
});

describe("GET team-stats", () => {
  it("averages per rep over the period's phone/video calls, scoped to the company", async () => {
    const j = await (await get("?days=7")).json();
    expect(j.reps).toEqual([expect.objectContaining({ name: "Ana", calls: 1, talkRatioTime: 0.4 })]);
    expect(st.filters).toContainEqual(["eq", "company_id", "co1"]);
    expect(st.filters).toContainEqual(["in", "coaching_sessions.context", ["phone", "video"]]);
    expect(st.filters.some(([m, k]) => m === "gte" && k === "coaching_sessions.started_at")).toBe(true);
    // C-CI-73: week by week, the team and each rep, the call in this week.
    expect(j.weeks.at(-1)).toMatchObject({ calls: 1, talkRatioTime: 0.4 });
    expect(j.repWeeks.r1.at(-1)).toMatchObject({ calls: 1, talkRatioTime: 0.4 });
    expect(j.weeks.reduce((k: number, w: { calls: number }) => k + w.calls, 0)).toBe(1);
  });
  it("only 7, 30 or 90 days", async () => {
    expect((await get("?days=12")).status).toBe(400);
  });
  it("managers only", async () => {
    vi.mocked(requireSalesCoachManager).mockResolvedValueOnce(null);
    expect((await get()).status).toBe(403);
  });
  it("a chosen team keeps only its people; a refused team is passed through (F10.9 / F16.6)", async () => {
    scope.result = { ok: true, members: new Set(["someone-else"]) };
    expect((await (await get("?days=30&team=x")).json()).reps).toEqual([]);
    scope.result = { ok: true, members: new Set(["r1"]) };
    expect((await (await get("?days=30&team=x")).json()).reps).toHaveLength(1);
    scope.result = { ok: false, status: 404, error: "Team not found." };
    expect((await get("?days=30&team=x")).status).toBe(404);
  });
  it("?category= (F10.9, 0367) keeps only calls whose current category is it; a failed category read is a 500", async () => {
    const C = "11111111-1111-4111-8111-111111111111";
    cat.map = new Map([["s1", "22222222-2222-4222-8222-222222222222"]]);
    expect((await (await get(`?days=7&category=${C}`)).json()).reps).toEqual([]);
    cat.map = new Map([["s1", C]]);
    expect((await (await get(`?days=7&category=${C}`)).json()).reps).toHaveLength(1);
    cat.map = null;
    expect((await get(`?days=7&category=${C}`)).status).toBe(500);
    expect((await get("?days=7&category=nope")).status).toBe(400);
  });
  describe("readiness benchmark (C-ENAB-39)", () => {
    const three = () => [
      { ...ROW, session_id: "a", rep_id: "r1", talk_ratio_time: 0.4 },
      { ...ROW, session_id: "b", rep_id: "r2", talk_ratio_time: 0.6 },
      { ...ROW, session_id: "c", rep_id: "r3", talk_ratio_time: 0.8 },
    ];
    it("no benchmark asked: none returned", async () => {
      const j = await (await get("?days=30")).json();
      expect(j.benchmark).toBeNull();
      expect(j.benchmarkReps).toEqual([]);
      expect(j.benchmarkRule).toBeNull();
    });
    it("picked reps: the average of their calls, and who they are", async () => {
      st.stats = three();
      const j = await (await get("?days=30&bench=00000000-0000-4000-8000-000000000001")).json();
      expect(j.benchmark).toBeNull(); // not a rep with calls here
      st.stats = three().map((x) => ({ ...x, rep_id: x.rep_id === "r1" ? "00000000-0000-4000-8000-000000000001" : x.rep_id }));
      const k = await (await get("?days=30&bench=00000000-0000-4000-8000-000000000001")).json();
      expect(k.benchmark.talkRatioTime).toBeCloseTo(0.4);
      expect(k.benchmarkRule).toBe("picked");
      expect((await get("?days=30&bench=nope")).status).toBe(400);
    });
    it("top: the call page's rule (top quarter by score, at least 2 people), from the period's scores", async () => {
      st.stats = [...three(), ...["r4", "r5", "r6", "r7", "r8"].map((id, i) => ({ ...ROW, session_id: `x${i}`, rep_id: id, talk_ratio_time: 0.5 }))];
      const sc = (rep: string, total: number) => Array.from({ length: 3 }, () => ({ rep_id: rep, total }));
      st.scores = [...sc("r1", 90), ...sc("r2", 85), ...sc("r3", 40), ...sc("r4", 50), ...sc("r5", 50), ...sc("r6", 50), ...sc("r7", 50), ...sc("r8", 50)];
      const j = await (await get("?days=30&bench=top")).json();
      expect(new Set(j.benchmarkReps)).toEqual(new Set(["r1", "r2"]));
      expect(j.benchmark.talkRatioTime).toBeCloseTo(0.5);
      expect(j.benchmarkRule).toBe("top");
      expect(st.filters).toContainEqual(["in", "channel", ["phone", "video"]]);
      st.scores = sc("r1", 90);
      expect((await (await get("?days=30&bench=top")).json()).benchmark).toBeNull();
      st.scoresError = { message: "boom" };
      expect((await get("?days=30&bench=top")).status).toBe(500);
    });
  });
});
