import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST …/pitch-recordings/reply (0467; C-CI-28). Pinned: a comment the caller's own client can't read is a 404 (their
 * RLS is who-may-reply); a reply to a reply goes on the thread's first comment; a named thread names the same people
 * plus its starter, minus the one replying; a hidden call or unseeable score is a 404 and a failed check a 500; the
 * starter is told, the replier never told about their own reply.
 */
const st = vi.hoisted(() => ({
  comments: new Map<string, Record<string, unknown>>(),
  readError: false,
  mentions: [] as Array<{ user_id: string }>,
  rpc: [] as Array<Record<string, unknown>>,
  hidden: false as boolean | null,
  seeable: true as boolean | null,
  notified: [] as Array<Record<string, unknown>>,
  callCompany: "co1",
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      let id = "";
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (_k: string, v: string) => ((id = v), q);
      q.maybeSingle = async () => (st.readError ? { data: null, error: { message: "x" } } : { data: st.comments.get(id) ?? null, error: null });
      return q;
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      q.maybeSingle = async () => ({
        data: table === "pitch_scores" ? { id: "p1", company_id: "co1", rep_id: "rep1", session_id: "s1" }
          : table === "coaching_sessions" ? { id: "s1", company_id: st.callCompany, agent_id: "rep7" }
          : { full_name: "Robin Rep" },
        error: null,
      });
      q.then = (r: (v: unknown) => unknown) => r({ data: st.mentions, error: null });
      return q;
    },
    rpc: async (_f: string, args: Record<string, unknown>) => (st.rpc.push(args), { data: "new1", error: null }),
  }),
}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => { if (st.hidden === null) throw new Error("x"); return new Set(st.hidden ? ["s1"] : []); }) }));
vi.mock("@/lib/coach/pitchScore/scoreVisibility", () => ({ visiblePitchIds: vi.fn(async () => { if (st.seeable === null) throw new Error("x"); return new Set(st.seeable ? ["p1"] : []); }) }));
vi.mock("@/lib/coach/recordings/notifyRecording", () => ({ notifyCommentMention: vi.fn(async (a: Record<string, unknown>) => (st.notified.push(a), true)) }));
import { POST } from "../route";

const ROOT = "11111111-1111-4111-8111-111111111111";
const REPLY = "22222222-2222-4222-8222-222222222222";
const post = (b: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never);
beforeEach(() => {
  st.comments = new Map([
    [ROOT, { id: ROOT, pitch_id: "p1", parent_id: null, author_id: "mgr1", visibility: "everyone", timestamp_s: 65 }],
    [REPLY, { id: REPLY, pitch_id: "p1", parent_id: ROOT, author_id: "mgr2", visibility: "everyone", timestamp_s: 65 }],
  ]);
  st.readError = false;
  st.mentions = [];
  st.rpc = [];
  st.hidden = false;
  st.seeable = true;
  st.notified = [];
  st.callCompany = "co1";
});

describe("a reply on a call with no score (0468)", () => {
  const CALL_ROOT = "33333333-3333-4333-8333-333333333333";
  beforeEach(() => {
    st.comments.set(CALL_ROOT, { id: CALL_ROOT, pitch_id: null, session_id: "s1", parent_id: null, author_id: "mgr1", visibility: "everyone", timestamp_s: 42 });
  });
  it("allowed: the reply is written, the starter told, about the call's owner, with no score id", async () => {
    expect((await post({ commentId: CALL_ROOT, body: "On it" })).status).toBe(200);
    expect(st.rpc[0]).toMatchObject({ p_parent: CALL_ROOT });
    expect(st.notified[0]).toMatchObject({ recipientId: "mgr1", repId: "rep7", sessionId: "s1", payload: { pitch_id: null, reply: true } });
  });
  it("refused: a hidden call, or a call in another company, is a 404 and nothing is written", async () => {
    st.hidden = true;
    expect((await post({ commentId: CALL_ROOT, body: "x" })).status).toBe(404);
    st.hidden = false;
    st.callCompany = "co2";
    expect((await post({ commentId: CALL_ROOT, body: "x" })).status).toBe(404);
    expect(st.rpc).toEqual([]);
  });
});

describe("comment reply", () => {
  it("replies on a comment the caller can read; the starter is told", async () => {
    const r = await post({ commentId: ROOT, body: " Thanks, will do " });
    expect(r.status).toBe(200);
    expect(st.rpc[0]).toEqual({ p_parent: ROOT, p_author: "rep1", p_body: "Thanks, will do", p_mentions: [] });
    expect(st.notified[0]).toMatchObject({ recipientId: "mgr1", payload: { reply: true, author_name: "Robin Rep", timestamp_s: 65 } });
  });
  it("a reply to a reply goes on the thread's first comment", async () => {
    await post({ commentId: REPLY, body: "Me too" });
    expect(st.rpc[0]!.p_parent).toBe(ROOT);
  });
  it("a comment the caller can't read is a 404; a failed read is a 500; nothing written", async () => {
    st.comments.delete(ROOT);
    expect((await post({ commentId: ROOT, body: "x" })).status).toBe(404);
    st.readError = true;
    expect((await post({ commentId: REPLY, body: "x" })).status).toBe(500);
    expect(st.rpc).toHaveLength(0);
  });
  it("a named thread: the same people plus its starter, minus the replier", async () => {
    st.comments.set(ROOT, { ...st.comments.get(ROOT)!, visibility: "named" });
    st.mentions = [{ user_id: "rep1" }, { user_id: "mgr3" }];
    await post({ commentId: ROOT, body: "ok" });
    expect((st.rpc[0]!.p_mentions as string[]).sort()).toEqual(["mgr1", "mgr3"]);
  });
  it("a hidden call or an unseeable score is a 404; a failed check is a 500", async () => {
    st.hidden = true;
    expect((await post({ commentId: ROOT, body: "x" })).status).toBe(404);
    st.hidden = null;
    expect((await post({ commentId: ROOT, body: "x" })).status).toBe(500);
    st.hidden = false;
    st.seeable = false;
    expect((await post({ commentId: ROOT, body: "x" })).status).toBe(404);
    st.seeable = null;
    expect((await post({ commentId: ROOT, body: "x" })).status).toBe(500);
    expect(st.rpc).toHaveLength(0);
  });
  it("replying on your own thread tells no one; empty or bad input is a 400", async () => {
    st.comments.set(ROOT, { ...st.comments.get(ROOT)!, author_id: "rep1" });
    await post({ commentId: ROOT, body: "note to self" });
    expect(st.notified).toHaveLength(0);
    expect((await post({ commentId: ROOT, body: "  " })).status).toBe(400);
    expect((await post({ commentId: "nope", body: "x" })).status).toBe(400);
  });
});
