import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Comments on a call with no score (0468; Gong gap C-CI-28). Before 0468 a comment could only name a score row, and 8 of
 * the 11 recent production calls with a transcript had none — so most calls could not be commented on at all.
 */

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "m1", companyId: "co1" }))));
const tree = vi.hoisted(() => ({ allows: true }));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => tree.allows) }));
vi.mock("@/lib/coach/recordings/notifyRecording", () => ({
  notifyRecordingEvent: vi.fn(async () => true),
  notifyCommentMention: vi.fn(async () => true),
}));
vi.mock("@/lib/coach/pitchScore/scoreVisibility", () => ({ visiblePitchIds: vi.fn(async (_a: unknown, _v: string, ids: string[]) => new Set(ids)) }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
// 0505: the comment's #tags run their agents after the response; here, at once.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn() }));
vi.mock("@/lib/coach/remote/engage/agents", () => ({ runAgentsForCommentTagged: vi.fn(async () => undefined) }));

const db = vi.hoisted(() => ({
  scored: false,
  callCompany: "co1",
  hidden: false,
  canSee: new Set<string>(),
  rpcs: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  people: [] as Array<{ id: string; full_name: string }>,
  // caller-scoped reads (GET)
  callerCall: { id: "s1", agent_id: "rep1" } as { id: string; agent_id: string } | null,
  callerPitch: null as { id: string } | null,
  commentFilters: [] as string[],
  comments: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, a: Record<string, unknown>) => {
      db.rpcs.push({ fn, args: a });
      if (fn === "rss_insert_call_comment") return { data: "k1", error: null };
      if (fn === "rss_call_hidden_for") return { data: db.hidden, error: null };
      return { data: db.canSee.has(a.viewer as string), error: null };
    },
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit"]) b[m] = () => b;
      b.maybeSingle = async () => {
        if (table === "pitch_scores") return { data: db.scored ? { id: "p1", company_id: "co1", rep_id: "rep1", session_id: "s1" } : null, error: null };
        if (table === "coaching_sessions") return { data: { id: "s1", company_id: db.callCompany, agent_id: "rep1" }, error: null };
        return { data: { full_name: "Mia Manager" }, error: null };
      };
      b.then = (res: (v: unknown) => unknown) =>
        res({ data: table === "profiles" ? db.people : table === "call_hides" && db.hidden ? [{ session_id: "00000000-0000-4000-8000-000000000001" }] : [], error: null });
      b.range = (f: number) => new Promise((res) => (b.then as (r: (x: unknown) => unknown) => unknown)((x: unknown) => res(f > 0 ? { data: [], error: null } : x)));
      b.insert = () => {
        throw new Error("a call comment is written by rss_insert_call_comment, never a bare insert");
      };
      return b;
    },
  }),
}));

vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "in"]) b[m] = () => b;
      b.eq = (c: string, v: string) => {
        if (table === "recording_comments") db.commentFilters.push(`eq:${c}=${v}`);
        return b;
      };
      b.is = (c: string, v: unknown) => {
        db.commentFilters.push(`is:${c}=${String(v)}`);
        return b;
      };
      b.or = (f: string) => {
        db.commentFilters.push(`or:${f}`);
        return b;
      };
      b.maybeSingle = async () => ({ data: table === "coaching_sessions" ? db.callerCall : table === "pitch_scores" ? db.callerPitch : null, error: null });
      b.then = (res: (v: unknown) => unknown) => res({ data: table === "recording_comments" ? db.comments : [], error: null });
      return b;
    },
  }),
}));

import { notifyRecordingEvent } from "@/lib/coach/recordings/notifyRecording";
import { runAgentsForCommentTagged } from "@/lib/coach/remote/engage/agents";
import { GET, POST } from "../route";

const post = (body: Record<string, unknown>) =>
  POST(new Request("http://x", { method: "POST", body: JSON.stringify({ sessionId: "00000000-0000-4000-8000-000000000001", timestampS: 42, body: "Ask about budget", ...body }) }) as never);

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(db, { scored: false, callCompany: "co1", hidden: false, rpcs: [], commentFilters: [], comments: [], callerPitch: null });
  db.callerCall = { id: "s1", agent_id: "rep1" };
  db.canSee = new Set(["m2"]);
  db.people = [{ id: "m2", full_name: "Sam Manager" }, { id: "m9", full_name: "Out Oftree" }];
  tree.allows = true;
});

describe("POST — a comment on a call with no score (0468)", () => {
  it("allowed: written by the call-keyed writer, sent to the call's owner, who is told", async () => {
    const res = await post({ sendToRep: true });
    expect(res.status).toBe(200);
    expect(db.rpcs.find((r) => r.fn === "rss_insert_call_comment")?.args).toMatchObject({
      p_company: "co1", p_session: "00000000-0000-4000-8000-000000000001", p_author: "m1", p_timestamp_s: 42, p_sent: true, p_visibility: "everyone",
    });
    expect(notifyRecordingEvent).toHaveBeenCalledWith(expect.objectContaining({ repId: "rep1", sessionId: "00000000-0000-4000-8000-000000000001", payload: expect.objectContaining({ pitch_id: null }) }));
  });
  it("a mention is checked against the CALL's read rule, not the score's", async () => {
    expect((await post({ mentions: ["m2"] })).status).toBe(200);
    expect(db.rpcs.map((r) => r.fn)).toContain("rss_comment_call_visible");
    expect(db.rpcs.map((r) => r.fn)).not.toContain("rss_comment_base_visible");
    const res = await post({ mentions: ["m9"] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Out Oftree can't see this call/);
  });
  it("refused: another company's call, a call outside the manager's tree, a call hidden from them — nothing written", async () => {
    db.callCompany = "co2";
    expect((await post({})).status).toBe(404);
    db.callCompany = "co1";
    tree.allows = false;
    expect((await post({})).status).toBe(404);
    tree.allows = true;
    db.hidden = true;
    expect((await post({})).status).toBe(404);
    expect(db.rpcs.map((r) => r.fn)).not.toContain("rss_insert_call_comment");
  });
  it("a call that has a score takes the comment on its score, not the call", async () => {
    db.scored = true;
    expect((await post({ visibility: "named", mentions: ["m2"] })).status).toBe(200);
    expect(db.rpcs.map((r) => r.fn)).not.toContain("rss_insert_call_comment");
    expect(db.rpcs.find((r) => r.fn === "rss_insert_comment")?.args).toMatchObject({ p_pitch: "p1" });
  });
  it("C-CI-85: a #tag in a comment everyone can read runs the agents watching it; a private note never does", async () => {
    expect((await post({ body: "Customer asked twice #SupportTicket and #pricing" })).status).toBe(200);
    expect(runAgentsForCommentTagged).toHaveBeenCalledWith(expect.anything(), { companyId: "co1", sessionId: "00000000-0000-4000-8000-000000000001", commentId: "k1", tags: ["supportticket", "pricing"] });
    vi.mocked(runAgentsForCommentTagged).mockClear();
    expect((await post({ body: "Note to self #supportticket", visibility: "only_me" })).status).toBe(200);
    expect((await post({ body: "For Sam #supportticket", visibility: "named", mentions: ["m2"] })).status).toBe(200);
    expect((await post({ body: "No tags here" })).status).toBe(200);
    expect(runAgentsForCommentTagged).not.toHaveBeenCalled();
  });
  it("refused: neither a score nor a valid call id", async () => {
    expect((await post({ sessionId: "not-a-uuid" })).status).toBe(400);
  });
});

describe("GET ?sessionId — the comments the caller may read, through their own client", () => {
  const get = (sid = "00000000-0000-4000-8000-000000000001") => GET({ nextUrl: new URL(`http://x/?sessionId=${sid}`), headers: new Headers() } as never);
  it("no score: only the call-alone comments are asked for; the new comment's key is the call", async () => {
    db.comments = [{ id: "k1", timestamp_s: 42, body: "Ask about budget", created_at: "2026-12-12T10:00:00Z", author_id: "m1", parent_id: null }];
    const res = await get();
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j).toMatchObject({ pitchId: null, repId: "rep1", viewerId: "u1" });
    expect(j.moments.map((m: { id: string; kind: string }) => [m.id, m.kind])).toEqual([["k1", "comment"]]);
    expect(db.commentFilters).toEqual(["eq:session_id=00000000-0000-4000-8000-000000000001", "is:pitch_id=null"]);
  });
  it("a score the caller can see: its comments and the call's", async () => {
    db.callerPitch = { id: "p1" };
    const j = await (await get()).json();
    expect(j.pitchId).toBe("p1");
    expect(db.commentFilters).toEqual(["or:pitch_id.eq.p1,session_id.eq.00000000-0000-4000-8000-000000000001"]);
  });
  it("refused: a call the caller can't open is a 404, and no comment is read", async () => {
    db.callerCall = null;
    expect((await get()).status).toBe(404);
    expect(db.commentFilters).toEqual([]);
  });
  it("refused: a malformed call id", async () => {
    expect((await get("x")).status).toBe(400);
  });
});
