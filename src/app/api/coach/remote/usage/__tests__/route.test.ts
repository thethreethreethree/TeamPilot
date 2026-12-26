import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn() }));
type Res = { data: unknown; error: unknown };
const st = vi.hoisted(() => ({ reads: {} as Record<string, Res>, filters: [] as Array<[string, string, unknown]>, rpcArgs: null as Record<string, unknown> | null }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    // 0327: sign-in times come from one database function (sessions + the web form), matched by user id.
    // Paged (review 2026-12-20): order() chains, range() answers the first page and an empty one after.
    rpc: (fn: string, args: Record<string, unknown>) => {
      st.rpcArgs = args;
      const res = fn === "rss_sign_in_times" ? (st.reads.rss_sign_in_times ?? { data: [], error: null }) : { data: null, error: { message: "unknown" } };
      const b: Record<string, unknown> = {};
      b.order = () => b;
      b.range = async (f: number) => (f > 0 ? { data: [], error: null } : res);
      return b;
    },
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "not", "gte", "limit", "order"]) b[m] = () => b;
      b.eq = (c: string, v: unknown) => (st.filters.push([t, c, v]), b);
      b.in = (c: string, v: unknown) => (st.filters.push([t, c, v]), b);
      b.then = (r: (v: unknown) => unknown) => r(st.reads[t] ?? { data: [], error: null });
      b.range = (f: number) => (f > 0 ? Promise.resolve({ data: [], error: null }) : b); // paged reads (2026-11-26)
      return b;
    },
  }),
}));

import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";
import { GET } from "../route";

const req = () => new Request("http://x/api") as never;
const recent = new Date(Date.now() - 86_400_000).toISOString();

beforeEach(() => {
  vi.mocked(requireSalesCoachManager).mockResolvedValue({ userId: "m", companyId: "co1" });
  vi.mocked(treeFilterRepsChecked).mockResolvedValue(["r1"]);
  st.filters = [];
  st.reads = {
    profiles: { data: [{ id: "m", full_name: "Mia" }, { id: "r1", full_name: "Rob" }, { id: "r9", full_name: "Other team" }], error: null },
    coaching_sessions: { data: [{ agent_id: "r1", started_at: recent }], error: null },
    ask_coach_chats: { data: [{ id: "ch", owner_id: "r1" }], error: null },
    ask_coach_turns: { data: [{ chat_id: "ch", created_at: recent }], error: null },
    // r1 signed in once on the web (both records, a second apart) and once on the mobile app (a session only).
    rss_sign_in_times: {
      data: [
        { user_id: "r1", at: recent, source: "password" },
        { user_id: "r1", at: new Date(Date.parse(recent) + 1000).toISOString(), source: "session" },
      ],
      error: null,
    },
  };
});

describe("GET /api/coach/remote/usage", () => {
  it("managers only", async () => {
    vi.mocked(requireSalesCoachManager).mockResolvedValue(null);
    expect((await GET(req())).status).toBe(403);
  });
  it("the caller's tree (and themself) only; every read pinned to the company and those people", async () => {
    const j = await (await GET(req())).json();
    expect(j.rows.map((r: { name: string }) => r.name)).toEqual(["Mia", "Rob"]);
    expect(j.rows[1]).toMatchObject({ last7: { calls: 1, questions: 1, signIns: 1 } });
    expect(st.filters).toContainEqual(["coaching_sessions", "agent_id", ["m", "r1"]]);
    expect(st.filters).toContainEqual(["coaching_sessions", "company_id", "co1"]);
    expect(st.filters).toContainEqual(["ask_coach_turns", "role", "user"]);
    expect(st.rpcArgs).toMatchObject({ p_company: "co1", p_users: ["m", "r1"] }); // sign-ins: company + those people only
  });
  it("a busy team: every call is counted, not an arbitrary 1,000 (review 2026-12-20)", async () => {
    st.reads.coaching_sessions = { data: Array.from({ length: 1500 }, (_, i) => ({ id: `s${i}`, agent_id: i < 1400 ? "r1" : "m", started_at: recent })), error: null };
    const j = await (await GET(req())).json();
    expect([j.rows[0].last7.calls, j.rows[1].last7.calls]).toEqual([100, 1400]);
    expect(j.capped).toEqual([]);
  });
  it("C-CI-77: emails and meetings — logged on deals, and Engage email steps done and meetings booked; pinned; a failed read is a 500", async () => {
    st.reads.deal_activities = { data: [{ actor_id: "r1", kind: "email_sent", occurred_at: recent }, { actor_id: "r1", kind: "meeting_held", occurred_at: recent }], error: null };
    st.reads.engage_activities = { data: [{ actor_id: "r1", enrolment_id: "e1", step_index: 0, action: "complete_step", created_at: recent }, { actor_id: "r1", enrolment_id: "e1", step_index: 1, action: "complete_step", created_at: recent }, { actor_id: "m", enrolment_id: "e1", step_index: 0, action: "meeting_booked", created_at: recent }], error: null };
    st.reads.engage_enrolments = { data: [{ id: "e1", flow_id: "f1" }], error: null };
    st.reads.engage_flows = { data: [{ id: "f1", steps: [{ kind: "email" }, { kind: "call" }] }], error: null };
    const j = await (await GET(req())).json();
    expect(j.rows[1].last7).toMatchObject({ emails: 2, meetings: 1 });
    expect(j.rows[0].last7).toMatchObject({ emails: 0, meetings: 1 });
    for (const t of ["deal_activities", "engage_activities", "engage_enrolments", "engage_flows"]) expect(st.filters).toContainEqual([t, "company_id", "co1"]);
    st.reads.engage_flows = { data: null, error: { message: "x" } };
    expect((await GET(req())).status).toBe(500);
    st.reads.engage_flows = { data: [], error: null };
    st.reads.deal_activities = { data: null, error: { message: "x" } };
    expect((await GET(req())).status).toBe(500);
  });
  it("a sign-in from the mobile app (a session with no web-form record) counts too; a failed sign-in read is a 500", async () => {
    st.reads.rss_sign_in_times = { data: [{ user_id: "r1", at: recent, source: "session" }, { user_id: "r1", at: recent, source: "password" }, { user_id: "r1", at: new Date(Date.parse(recent) + 3_600_000).toISOString(), source: "session" }], error: null };
    expect((await (await GET(req())).json()).rows[1].last7.signIns).toBe(2);
    st.reads.rss_sign_in_times = { data: null, error: { message: "x" } };
    expect((await GET(req())).status).toBe(500);
  });
  it("connect rate (F25.8): phone and video calls with an outcome; a door pitch or an outcome-less call isn't judged", async () => {
    st.reads.coaching_sessions = {
      data: [
        { agent_id: "r1", started_at: recent, context: "phone", outcome: "sold" },
        { agent_id: "r1", started_at: recent, context: "video", outcome: "no_contact" },
        { agent_id: "r1", started_at: recent, context: "phone", outcome: null },
        { agent_id: "r1", started_at: recent, context: "in_person", outcome: "no_contact" },
      ],
      error: null,
    };
    const row = (await (await GET(req())).json()).rows[1];
    expect(row.reached7).toEqual({ reached: 1, withOutcome: 2 });
    expect(row.last7.calls).toBe(4);
  });
  it("never sends anyone's email to the browser", async () => {
    expect(JSON.stringify(await (await GET(req())).json())).not.toMatch(/@example\.com/i);
  });
  it("a failed source is a 500, never a lower count", async () => {
    st.reads.training_attempts = { data: null, error: { message: "x" } };
    expect((await GET(req())).status).toBe(500);
  });
});

describe("GET usage — a team with many Ask Coach chats (2026-12-10)", () => {
  it("450 chats: the questions read goes at most 100 chat ids a request", async () => {
    st.reads.ask_coach_chats = { data: Array.from({ length: 450 }, (_, i) => ({ id: `ch${i}`, owner_id: "r1" })), error: null };
    expect((await GET(req())).status).toBe(200);
    const sizes = st.filters.filter(([t, c]) => t === "ask_coach_turns" && c === "chat_id").map(([, , v]) => (v as unknown[]).length);
    expect(sizes.length).toBeGreaterThan(1);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(100);
  });
});
