import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/team-norms (C-CI-72). Pinned: both reads are pinned to the caller's company (service role, so the
 * pin is the boundary); a failed read is a 500, never "no norms"; the answer carries averages and counts only.
 */
const st = vi.hoisted(() => ({ eqs: [] as Array<[string, unknown]>, fail: "" as string, hidden: new Set<string>(), hideFail: false }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenInCompanyFrom: vi.fn(async () => { if (st.hideFail) throw new Error("x"); return st.hidden; }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = { table };
      for (const m of ["select", "gte", "in", "order", "range"]) q[m] = () => q;
      q.eq = (k: string, v: unknown) => (st.eqs.push([`${table}.${k}`, v]), q);
      return q;
    },
  }),
}));
vi.mock("@/lib/supabase/paginate", () => ({
  fetchAllPagedResult: vi.fn(async (make: (a: number, b: number) => { table: string }) => {
    const q = make(0, 999);
    if (st.fail === q.table) return { data: null, error: new Error("boom") };
    if (q.table === "session_interaction_stats") {
      return { data: ["a", "b", "c", "d"].map((r) => ({ session_id: `s-${r}`, rep_id: r, transcript_version: 1, talk_ratio_time: 0.5, longest_rep_monologue_ms: null, longest_customer_story_ms: null, interactivity: null, patience_ms: null, rep_questions_per_hour: null })), error: null };
    }
    return { data: [], error: null };
  }),
}));
import { GET } from "../route";

beforeEach(() => {
  st.eqs = [];
  st.fail = "";
  st.hidden = new Set();
  st.hideFail = false;
});

describe("team-norms", () => {
  it("reads both tables pinned to the caller's company and answers averages only", async () => {
    const j = await (await GET(new Request("http://x") as never)).json();
    expect(st.eqs).toEqual([["session_interaction_stats.company_id", "co1"], ["pitch_scores_by_channel.company_id", "co1"]]);
    expect(j).toMatchObject({ days: 30, teamReps: 4, topReps: 0, top: null });
    expect(j.team.talkRatioTime).toBe(0.5);
    expect(JSON.stringify(j)).not.toMatch(/"repId"|"name"/);
  });
  it("a call hidden from the caller is left out (0337); a failed hidden check is a 500", async () => {
    st.hidden = new Set(["s-a"]);
    const j = await (await GET(new Request("http://x") as never)).json();
    expect(j.teamReps).toBe(3);
    expect(j.team).toBeNull();
    st.hideFail = true;
    expect((await GET(new Request("http://x") as never)).status).toBe(500);
  });
  it("a failed read is a 500", async () => {
    st.fail = "pitch_scores_by_channel";
    expect((await GET(new Request("http://x") as never)).status).toBe(500);
  });
});
