import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/v1/coaching (F31.3): pinned, hidden calls left out, the inbox's own rule, counts only, a failed read is a 500. */
const st = vi.hoisted(() => ({
  key: null as Record<string, unknown> | null,
  eqs: [] as Array<[string, string, unknown]>,
  sessions: [] as Array<{ id: string }>,
  hidden: new Set<string>(),
  asked: [] as string[][],
  events: [] as unknown[],
  failEvents: false,
  n: 0,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenInCompanyFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/feedback", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/feedback")>()),
  loadCoachingEvents: vi.fn(async (_a: unknown, _c: string, ids: string[]) => {
    if (st.failEvents) throw new Error("boom");
    st.asked.push([...ids]);
    return st.events;
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "in", "gte", "neq", "is", "lt"]) q[m] = () => q;
      q.eq = (col: string, v: unknown) => (st.eqs.push([table, col, v]), q);
      q.maybeSingle = async () => ({ data: table === "api_keys" ? st.key : table === "profiles" ? { role: "CEO", status: "active" } : null, error: null });
      q.range = async (f: number) => ({ data: table === "coaching_sessions" && f === 0 ? st.sessions : [], error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: null, error: null, count: 0 });
      q.insert = async () => ({ error: null });
      return q;
    },
  }),
}));
import { readResource } from "../publicApiRead";

const req = (path: string) => {
  st.key = st.key ? { ...st.key, id: `k-coach-${st.n++}` } : st.key; // the per-second limit is per key
  return new Request(`http://x${path}`, { headers: { authorization: `Bearer els_${"a".repeat(43)}` } });
};
const now = Date.now();
const ago = (d: number) => new Date(now - d * 86_400_000);
beforeEach(() => {
  st.key = { id: "k", company_id: "co1", created_by: "admin-1", scopes: ["read"], revoked_at: null };
  st.eqs = [];
  st.sessions = [{ id: "s1" }, { id: "s2" }, { id: "s3" }];
  st.hidden = new Set();
  st.asked = [];
  st.failEvents = false;
  st.events = [
    { kind: "comment_sent_to_rep", managerId: "m1", repId: "r", at: ago(2), sessionId: "s1" },
    { kind: "comment_sent_to_rep", managerId: "m1", repId: "r", at: ago(3), sessionId: "s2" },
    { kind: "comment_draft", managerId: "m2", repId: "r", at: ago(2), sessionId: "s1" },
    { kind: "comment_sent_to_rep", managerId: "m3", repId: "r", at: ago(45), sessionId: "s1" },
  ];
});

describe("public API: coaching (F31.3)", () => {
  it("allowed: per manager over the period, by the inbox's rule — drafts and older feedback don't count; pinned", async () => {
    const r = await readResource(req("/api/v1/coaching?days=30"), "coaching");
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.days).toBe(30);
    expect(j.managers).toEqual([{ managerId: "m1", feedbackGiven: 2, callsWithFeedback: 2, callsWithComments: 2, callsScoreChanged: 0, callsInPerson: 0 }]);
    expect(st.eqs).toContainEqual(["coaching_sessions", "company_id", "co1"]);
    expect(JSON.stringify(j)).not.toMatch(/"text"|comment"/);
  });
  it("refused: calls with an active hide never reach the count", async () => {
    st.hidden = new Set(["s2"]);
    await readResource(req("/api/v1/coaching"), "coaching");
    expect(st.asked.flat()).toEqual(["s1", "s3"]);
  });
  it("refused: days other than 7 / 30 / 90 → 400; no key → 401", async () => {
    expect((await readResource(req("/api/v1/coaching?days=365"), "coaching")).status).toBe(400);
    expect((await readResource(new Request("http://x/api/v1/coaching"), "coaching")).status).toBe(401);
  });
  it("a failed coaching read is a 500, never zero feedback", async () => {
    st.failEvents = true;
    const r = await readResource(req("/api/v1/coaching"), "coaching");
    expect(r.status).toBe(500);
  });
});
