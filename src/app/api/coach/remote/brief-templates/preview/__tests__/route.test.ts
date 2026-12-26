import { describe, it, expect, vi, beforeEach } from "vitest";
import { briefPreviewRunKey } from "@/lib/coach/v5/paidRunKeys";
// The run claim (sweep 2026-12-26): the real withAiRunClaim over a stand-in once_claims store that holds a key while its run goes.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["claim", c.key]);
    if (claims.held.has(c.key)) return "taken";
    claims.held.add(c.key);
    return "won";
  },
  releaseOnce: async (_db: unknown, c: { key: string }) => {
    claims.calls.push(["release", c.key]);
    claims.held.delete(c.key);
  },
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
});

/**
 * POST /api/coach/remote/brief-templates/preview (C-AI-04). Pinned: managers only; the call and its transcript are
 * opened through the caller's client (unknown → 404 with no AI call); the unsaved sections go through the same AI step
 * as a saved run; nothing is written; the suppressed verdict is passed on; bad input and empty transcripts are said.
 */
const S1 = "44444444-4444-4444-8444-444444444444";
const st = vi.hoisted(() => ({
  mgr: { userId: "m1", companyId: "co1" } as unknown,
  session: null as unknown,
  lines: null as unknown,
  answers: null as unknown,
  asked: [] as unknown[],
  dbUsed: [] as unknown[],
  hits: new Map() as Map<string, unknown> | null,
  hitsRead: [] as unknown[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => st.mgr)));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const CALLER = { caller: true };
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => CALLER }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async (_id: string, db: unknown) => (st.dbUsed.push(db), st.session)) }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ loadLines: vi.fn(async (db: unknown) => (st.dbUsed.push(db), st.lines)) }));
vi.mock("@/lib/coach/remote/briefTemplatesRun", () => ({
  answerSections: vi.fn(async (...a: unknown[]) => (st.asked.push(a), st.answers)),
  // C-AI-03: where a section's tracker was heard, read through the caller's client.
  loadTrackerHits: vi.fn(async (db: unknown, _s: string, version: number, ids: string[]) => (st.dbUsed.push(db), st.hitsRead.push({ version, ids }), st.hits)),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";

const SECTIONS = [{ question: "What budget did they mention?", instructions: "" }];
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: typeof b === "string" ? b : JSON.stringify(b) }));
beforeEach(() => {
  st.mgr = { userId: "m1", companyId: "co1" };
  st.session = { id: S1, context: "video", sessionKind: "sales", startedAt: "2026-12-01T10:00:00Z", audioStartedAt: null };
  st.lines = { version: 2, lines: [{ seq: 1, speaker: "customer", text: "We have 20k.", atMs: 0 }, { seq: 2, speaker: "rep", text: "Great.", atMs: 1000 }] };
  st.answers = [{ question: "What budget did they mention?", answer: "20k.", seqs: [1], atMs: [0] }];
  st.asked = [];
  st.dbUsed = [];
  st.hits = new Map();
  st.hitsRead = [];
});

describe("brief template preview", () => {
  it("allowed: answers the unsaved questions on a call opened through the caller's client; nothing stored", async () => {
    const r = await post({ sessionId: S1, sections: SECTIONS });
    expect(r.status).toBe(200);
    expect((await r.json()).answers[0]).toMatchObject({ answer: "20k.", seqs: [1] });
    expect(st.asked[0]).toEqual(["co1", S1, SECTIONS, (st.lines as { lines: unknown }).lines, new Map()]);
    expect(st.dbUsed).toEqual([CALLER, CALLER, CALLER]);
  });
  it("refused: not a manager (403), a call the caller can't open (404), not a phone/video sales call (400) — no AI call", async () => {
    st.mgr = null;
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(403);
    st.mgr = { userId: "m1", companyId: "co1" };
    st.session = null;
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(404);
    st.session = { id: S1, context: "in_person", sessionKind: "sales", startedAt: "2026-12-01T10:00:00Z", audioStartedAt: null };
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(400);
    expect(st.asked).toEqual([]);
  });
  it("bad input is a 400: no call, no questions, not JSON", async () => {
    expect((await post({ sections: SECTIONS })).status).toBe(400);
    expect((await post({ sessionId: S1, sections: [] })).status).toBe(400);
    expect((await post("{")).status).toBe(400);
    expect(st.asked).toEqual([]);
  });
  it("no transcript is a 409; a failed transcript read a 500; suppressed is said; an unusable reply a 502", async () => {
    st.lines = { version: 1, lines: [] };
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(409);
    st.lines = null;
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(500);
    st.lines = { version: 2, lines: [{ seq: 1, speaker: "c", text: "a", atMs: 0 }, { seq: 2, speaker: "r", text: "b", atMs: 1 }] };
    st.answers = "suppressed";
    expect(await (await post({ sessionId: S1, sections: SECTIONS })).json()).toEqual({ answers: null, suppressed: true });
    st.answers = null;
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(502);
  });
  it("C-AI-03: a tracker section's hits are read as the caller at the transcript version and passed on; a failed read is a 500", async () => {
    const T = "55555555-5555-4555-8555-555555555555";
    const hits = new Map([[T, [{ seq: 1, matched: "budget" }]]]);
    st.hits = hits;
    expect((await post({ sessionId: S1, sections: [...SECTIONS, { question: "Where did pricing come up?", instructions: "", trackerId: T }] })).status).toBe(200);
    expect(st.hitsRead).toEqual([{ version: 2, ids: [T] }]);
    expect(st.dbUsed.every((d) => d === CALLER)).toBe(true);
    expect((st.asked[0] as unknown[])[4]).toBe(hits);
    st.hits = null;
    st.asked = [];
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(500);
    expect(st.asked).toEqual([]);
  });
});

describe("brief template preview run claim (sweep 2026-12-26)", () => {
  it("a second press while the first is answered is a 409 busy answer, and the preview is paid for once", async () => {
    const { answerSections } = await import("@/lib/coach/remote/briefTemplatesRun");
    let finish!: () => void;
    vi.mocked(answerSections).mockImplementationOnce(async (...a: unknown[]) => {
      st.asked.push(a);
      await new Promise<void>((r) => (finish = r));
      return st.answers as never;
    });
    const first = post({ sessionId: S1, sections: SECTIONS });
    await vi.waitFor(() => expect(st.asked).toHaveLength(1));
    const second = await post({ sessionId: S1, sections: SECTIONS });
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    finish();
    expect((await first).status).toBe(200);
    expect(st.asked).toHaveLength(1);
    const key = briefPreviewRunKey("m1", S1, SECTIONS);
    expect(claims.calls).toEqual([["claim", key], ["claim", key], ["release", key]]);
  });
  it("other sections are another run; a refusal before the run takes no claim", async () => {
    await post({ sessionId: S1, sections: SECTIONS });
    await post({ sessionId: S1, sections: [{ question: "Who decides?", instructions: "" }] });
    expect(claims.calls[0]![1]).not.toBe(claims.calls[2]![1]);
    claims.calls = [];
    st.session = null;
    expect((await post({ sessionId: S1, sections: SECTIONS })).status).toBe(404);
    expect(claims.calls).toEqual([]);
  });
});
