import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/:id/debrief — the Meeting Debrief (Action Mode edits 2026-12-15). Pinned: the rep's words are
 * recorded BEFORE the paid AI call and a failed save stops it (§3.3); only the call's rep writes it; a rep's teammate
 * cannot read it; a failed read is 500, never "no debrief yet"; quotes not in the transcript are dropped.
 */
const st = vi.hoisted(() => ({
  user: "rep-1",
  session: null as null | Record<string, unknown>,
  lines: null as null | { lines: Array<{ speaker: string; text: string }>; version: number },
  profile: { role: "member", sales_coach_role: null, company_id: "co1", status: "active" } as Record<string, unknown> | null,
  events: [] as Array<Record<string, unknown>>,
  readError: null as null | { message: string },
  insertError: null as null | { message: string },
  inserts: [] as Array<Record<string, unknown>>,
}));
// The run claim (review round 49): a stand-in for withAiRunClaim that holds a key while its run goes.
const claim = vi.hoisted(() => ({ keys: [] as string[], live: new Set<string>(), max: [] as number[] }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; maxDurationSeconds: number }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      claim.max.push(a.maxDurationSeconds);
      if (claim.live.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.live.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.live.delete(a.key);
      }
    },
  };
});
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: st.user, companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => st.session) }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ loadLines: vi.fn(async () => st.lines) }));
vi.mock("@/lib/claude", () => ({ meetingDebriefCoach: vi.fn() }));
const gate = vi.hoisted(() => ({ tree: true as boolean | null, hidden: false as boolean | "fails" }));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => gate.tree) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => {
    if (gate.hidden === "fails") throw new Error("down");
    return new Set(gate.hidden ? ids : []);
  }),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({ from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "eq"]) q[m] = () => q; q.maybeSingle = async () => ({ data: st.profile, error: null }); return q; } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order"]) q[m] = () => q;
      q.limit = async () => (st.readError ? { data: null, error: st.readError } : { data: st.events, error: null });
      q.insert = (row: Record<string, unknown>) => {
        st.inserts.push(row);
        const res = st.insertError ? { data: null, error: st.insertError } : { data: { id: `e${st.inserts.length}` }, error: null };
        return { select: () => ({ single: async () => res }), then: (r: (v: unknown) => unknown) => r(res) };
      };
      return q;
    },
  }),
}));

import { meetingDebriefCoach } from "@/lib/claude";
import { GET, POST } from "../route";
import { debriefRunKey } from "@/lib/coach/remote/askRunKey";

const CALL = "11111111-1111-4111-8111-111111111111";
const ctx = { params: Promise.resolve({ id: CALL }) };
const post = (text: string) => POST(new Request("http://x", { method: "POST", body: JSON.stringify({ text }) }) as never, ctx);
const get = () => GET(new Request("http://x") as never, ctx);
const ai = vi.mocked(meetingDebriefCoach);
const DEBRIEF = "They liked the price lock but went quiet on channels.";

beforeEach(() => {
  vi.clearAllMocks();
  st.user = "rep-1";
  st.session = { id: CALL, context: "phone", sessionKind: "sales", companyId: "co1", agentId: "rep-1", clientLabel: "Pat", startedAt: "2026-12-15T10:00:00Z" };
  st.lines = { lines: [{ speaker: "agent", text: "We can lock the price for two years." }, { speaker: "customer", text: "Okay, that sounds good." }], version: 1 };
  st.profile = { role: "member", sales_coach_role: null, company_id: "co1", status: "active" };
  st.events = [];
  st.readError = null;
  st.insertError = null;
  st.inserts = [];
  gate.tree = true;
  gate.hidden = false;
  claim.keys = [];
  claim.max = [];
  claim.live.clear();
  ai.mockResolvedValue({
    suppressed: false,
    text: JSON.stringify({
      agree: [{ point: "They did like the price lock — it landed.", quote: "Okay, that sounds good." }],
      add: [{ point: "You never asked which channels matter.", quote: "a line nobody said" }],
      next_time: "Ask what they watch before you quote.",
    }),
  } as never);
});

describe("POST — the rep's debrief, then the coach's feedback", () => {
  it("records the debrief first, then answers from the transcript and the debrief, and stores the feedback", async () => {
    const res = await post(DEBRIEF);
    expect(res.status).toBe(200);
    expect(st.inserts.map((r) => r.kind)).toEqual(["coach.meeting_debrief_written", "coach.meeting_debrief_feedback"]);
    expect(st.inserts[0]).toMatchObject({ company_id: "co1", actor: "rep-1", subject: `sales_session:${CALL}`, payload: { text: DEBRIEF } });
    expect(String(ai.mock.calls[0]![0].userMessage)).toContain(DEBRIEF);
    expect(String(ai.mock.calls[0]![0].userMessage)).toContain("We can lock the price for two years.");
    const j = await res.json();
    // A quote not in the transcript is dropped; dashes are taken out.
    expect(j.feedback).toEqual({
      agree: [{ point: "They did like the price lock, it landed.", quote: "Okay, that sounds good." }],
      add: [{ point: "You never asked which channels matter.", quote: null }],
      nextTime: "Ask what they watch before you quote.",
    });
    expect(st.inserts[1]!.payload).toMatchObject({ debrief_event_id: "e1" });
  });

  it("a failed save stops BEFORE the paid AI call", async () => {
    st.insertError = { message: "down" };
    const res = await post(DEBRIEF);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/Couldn't save your debrief/);
    expect(ai).not.toHaveBeenCalled();
  });

  it("only the call's rep writes it — a manager cannot write it for them", async () => {
    st.user = "mgr-1";
    expect((await post(DEBRIEF)).status).toBe(403);
    expect(st.inserts).toEqual([]);
  });

  it("a meeting or an in-person call has no sales debrief", async () => {
    st.session = { ...st.session, sessionKind: "meeting" };
    expect((await post(DEBRIEF)).status).toBe(409);
    st.session = { ...st.session, sessionKind: "sales", context: "in_person" };
    expect((await post(DEBRIEF)).status).toBe(400);
    expect(ai).not.toHaveBeenCalled();
  });

  it("AI off for the company: the debrief is kept and that is said", async () => {
    ai.mockResolvedValueOnce({ suppressed: true, text: "" } as never);
    const res = await post(DEBRIEF);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ debrief: DEBRIEF, feedback: null, error: expect.stringMatching(/saved/) });
  });

  it("the same words again answer the feedback on record, without a second debrief or a second AI call", async () => {
    st.events = [
      { id: "f1", kind: "coach.meeting_debrief_feedback", payload: { debrief_event_id: "w1", feedback: { agree: [], add: [], nextTime: "Ask first." } }, created_at: "2026-12-15T11:00:01Z" },
      { id: "w1", kind: "coach.meeting_debrief_written", payload: { text: DEBRIEF }, created_at: "2026-12-15T11:00:00Z" },
    ];
    const res = await post(DEBRIEF);
    expect(res.status).toBe(200);
    expect((await res.json()).feedback.nextTime).toBe("Ask first.");
    expect(st.inserts).toEqual([]);
    expect(ai).not.toHaveBeenCalled();
  });
});

describe("GET — the rep and their managers only", () => {
  it("the rep reads their latest debrief with the feedback written for it", async () => {
    st.events = [{ id: "w1", kind: "coach.meeting_debrief_written", payload: { text: DEBRIEF }, created_at: "2026-12-15T11:00:00Z" }];
    const j = await (await get()).json();
    expect(j).toMatchObject({ debrief: DEBRIEF, feedback: null, isOwner: true });
  });
  it("a teammate who can open the call gets 404; a manager reads it", async () => {
    st.user = "peer-1";
    expect((await get()).status).toBe(404);
    st.profile = { role: "admin", sales_coach_role: null, company_id: "co1", status: "active" };
    const res = await get();
    expect(res.status).toBe(200);
    expect((await res.json()).isOwner).toBe(false);
  });
  it("a manager outside the rep's reporting tree gets 404 (0273)", async () => {
    st.user = "mgr-2";
    st.profile = { role: "admin", sales_coach_role: null, company_id: "co1", status: "active" };
    gate.tree = false;
    expect((await get()).status).toBe(404);
    gate.tree = null; // a failed tree check
    expect((await get()).status).toBe(503);
  });
  it("a call hidden from the viewer (0337) is 404; a failed hidden check refuses, never shows it", async () => {
    gate.hidden = true;
    expect((await get()).status).toBe(404);
    expect((await post(DEBRIEF)).status).toBe(404);
    gate.hidden = "fails";
    expect((await get()).status).toBe(503);
    expect(ai).not.toHaveBeenCalled();
  });
  it("a failed read is 500, never 'no debrief yet'", async () => {
    st.readError = { message: "down" };
    expect((await get()).status).toBe(500);
  });
});

describe("POST — one answer per debrief at a time (review round 49)", () => {
  it("the same words sent while the first answer is being written are a 409 building: nothing saved twice, nothing paid; the first press runs", async () => {
    const key = debriefRunKey("rep-1", { sessionId: CALL, text: DEBRIEF });
    claim.live.add(key);
    const held = await post(DEBRIEF);
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ building: true });
    expect(st.inserts).toEqual([]);
    expect(ai).not.toHaveBeenCalled();
    claim.live.clear();
    const first = await post(DEBRIEF);
    expect(first.status).toBe(200);
    expect(ai).toHaveBeenCalledTimes(1);
    expect(claim.keys).toEqual([key, key]);
    expect(claim.max).toEqual([60, 60]);
  });

  it("the key holds the call's and the rep's ids and a hash, never the rep's words, and other words are another key", () => {
    const key = debriefRunKey("rep-1", { sessionId: CALL, text: DEBRIEF });
    expect(key).toMatch(new RegExp(`^debrief:rep-1:[0-9a-f]{64}$`));
    expect(key).not.toContain("price");
    expect(debriefRunKey("rep-1", { sessionId: CALL, text: `  ${DEBRIEF} ` })).toBe(key);
    expect(debriefRunKey("rep-1", { sessionId: CALL, text: `${DEBRIEF} More.` })).not.toBe(key);
    expect(debriefRunKey("rep-1", { sessionId: "22222222-2222-4222-8222-222222222222", text: DEBRIEF })).not.toBe(key);
    expect(debriefRunKey("11111111-1111-4111-8111-111111111111", { sessionId: CALL, text: DEBRIEF }).length).toBeLessThanOrEqual(200);
  });
});
