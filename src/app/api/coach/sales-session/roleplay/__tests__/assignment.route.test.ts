import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /roleplay review with an assignmentId (RSS Phase 7). Pins: an assignment that is not the caller's is a 404
 * with no LLM spend; an assigned review is scored against the SCENARIO's skill (not a client-sent focus) and returns
 * the pass result against the scenario's mark.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-service-key";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getCurrentSalesCorpus: vi.fn(async () => null) }));
vi.mock("@/lib/claude", () => ({ dissectCoachV5: vi.fn() }));
vi.mock("@/lib/coach/v5/practiceAnalytics", () => ({ recordPracticeScore: vi.fn() }));
vi.mock("@/lib/coach/gamification/notify", () => ({ notifyTrainingAttempted: vi.fn() }));
const h = vi.hoisted(() => ({
  tags: [] as Array<{ element_id: string }>,
  tagsFail: false,
  inserts: [] as Array<Record<string, unknown>>,
  insertErrors: [] as Array<{ code?: string; message: string } | null>,
  afters: [] as Array<() => unknown>,
  seen: [] as unknown[],
  seenErr: null as null | { code?: string; message: string },
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      // 0557: the read of an earlier attempt with this practice's fingerprint.
      q.limit = async () => (h.seenErr ? { data: null, error: h.seenErr } : { data: h.seen, error: null });
      q.insert = (row: Record<string, unknown>) => {
        h.inserts.push(row);
        return Promise.resolve({ error: h.insertErrors.shift() ?? null });
      };
      q.then = (r: (v: unknown) => unknown) => r(h.tagsFail ? { data: null, error: { message: "boom" } } : { data: h.tags, error: null });
      return q;
    },
  }),
}));
// after() callbacks are collected; a test that checks what is recorded runs them itself.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void h.afters.push(fn) }));
vi.mock("@/lib/coach/remote/training", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/training")>()),
  assignmentForRep: vi.fn(),
}));

import { createClient } from "@/lib/supabase/server";
import { dissectCoachV5 } from "@/lib/claude";
import { assignmentForRep } from "@/lib/coach/remote/training";
import { POST } from "../route";
import { practiceFingerprint, sealReply } from "@/lib/coach/roleplaySeal";
import { notifyTrainingAttempted } from "@/lib/coach/gamification/notify";
import { recordPracticeScore } from "@/lib/coach/v5/practiceAnalytics";

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];
const review = {
  phase: "review",
  context: "phone",
  persona: "Busy owner",
  focus: "something the client chose",
  assignmentId: "0b6f7c1e-1111-4222-8333-944455556666",
  messages: [
    { role: "rep", text: "Can I ask what matters most to you?" },
    // The prospect's line as the server sealed it on the turn (roleplaySeal.ts).
    { role: "prospect", text: "Price.", seal: sealReply({ assignmentId: "a1", repId: "rep1" }, [{ role: "rep", text: "Can I ask what matters most to you?" }], "Price.") },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  h.tags = [];
  h.tagsFail = false;
  h.inserts = [];
  h.insertErrors = [];
  h.afters = [];
  h.seen = [];
  h.seenErr = null;
  mock(createClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "rep1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { company_id: "co1" } }) }) }) }),
  });
});

describe("assigned practice review", () => {
  it("404 when the assignment is not the caller's — no LLM call", async () => {
    mock(assignmentForRep).mockResolvedValue(null);
    expect((await POST(req(review))).status).toBe(404);
    expect(dissectCoachV5).not.toHaveBeenCalled();
  });

  it("scores the scenario's skill and returns the pass result", async () => {
    mock(assignmentForRep).mockResolvedValue({
      id: "a1",
      assignedBy: "mgr1",
      scenario: { id: "sc1", title: "Price pushback", focus: "Handle a price objection with value", pass_score: 70 },
    });
    mock(dissectCoachV5).mockResolvedValue({
      text: JSON.stringify({ summary: "Good.", whatWorked: ["asked"], toImprove: [], correctLine: null, applied: true, score: 75, nextRep: "Again." }),
    });
    const res = await POST(req(review));
    const body = await res.json();
    expect(res.status).toBe(200);
    const sent = mock(dissectCoachV5).mock.calls[0]![0] as { systemPrompt: string; userMessage: string };
    expect(sent.systemPrompt).toContain("Handle a price objection with value");
    expect(sent.systemPrompt).not.toContain("something the client chose");
    expect(sent.systemPrompt).toContain("a phone call");
    expect(body.attempt).toEqual({ passed: true, passScore: 70 });
  });
});

describe("assigned practice review — the scenario's rubric items (C-ENAB-17)", () => {
  const assigned = () =>
    mock(assignmentForRep).mockResolvedValue({ id: "a1", assignedBy: "mgr1", scenario: { id: "sc1", title: "Price pushback", focus: "Handle price", pass_score: 70 } });

  it("asks for a grade per tagged item and returns them in the scenario's order; an item left out is not graded", async () => {
    assigned();
    h.tags = [{ element_id: "intro.reasonForCall" }, { element_id: "disc.usage" }, { element_id: "retired.item" }];
    mock(dissectCoachV5).mockResolvedValue({
      text: JSON.stringify({
        summary: "Ok.", whatWorked: [], toImprove: [], correctLine: null, applied: true, score: 60, nextRep: "x",
        criteria: [{ id: "intro.reasonForCall", grade: "hit", evidence: "Fiber just went live on your street" }, { id: "made.up", grade: "hit", evidence: "x" }],
      }),
    });
    const body = await (await POST(req(review))).json();
    const sent = mock(dissectCoachV5).mock.calls[0]![0] as { systemPrompt: string };
    expect(sent.systemPrompt).toContain('id "intro.reasonForCall": Reason for the call');
    expect(sent.systemPrompt).toContain('id "disc.usage"');
    expect(sent.systemPrompt).not.toContain("retired.item");
    expect(body.scorecard.criteria).toEqual([
      { id: "intro.reasonForCall", label: "Reason for the call", grade: "hit", evidence: "Fiber just went live on your street" },
      { id: "disc.usage", label: "Internet usage", grade: "not_graded", evidence: "" },
    ]);
  });

  it("a scenario with no tagged items reviews as before, with no rubric items", async () => {
    assigned();
    mock(dissectCoachV5).mockResolvedValue({ text: JSON.stringify({ summary: "Ok.", whatWorked: [], toImprove: [], correctLine: null, applied: true, score: 60, nextRep: "x" }) });
    const body = await (await POST(req(review))).json();
    expect(body.scorecard).not.toHaveProperty("criteria");
    expect((mock(dissectCoachV5).mock.calls[0]![0] as { systemPrompt: string }).systemPrompt).not.toContain("ALSO grade");
  });

  it("a failed rubric-item read is a 500 before any AI spend, never a review without the items", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    assigned();
    h.tagsFail = true;
    expect((await POST(req(review))).status).toBe(500);
    expect(dissectCoachV5).not.toHaveBeenCalled();
  });
});

describe("assigned practice — the attempt keeps its item grades (0549)", () => {
  const graded = () => {
    mock(assignmentForRep).mockResolvedValue({ id: "a1", assignedBy: "mgr1", scenario: { id: "sc1", title: "Price pushback", focus: "Handle price", pass_score: 70 } });
    h.tags = [{ element_id: "intro.reasonForCall" }];
    mock(dissectCoachV5).mockResolvedValue({
      text: JSON.stringify({ summary: "Ok.", whatWorked: [], toImprove: [], correctLine: null, applied: true, score: 60, nextRep: "x",
        criteria: [{ id: "intro.reasonForCall", grade: "hit", evidence: "Fiber just went live on your street" }] }),
    });
  };
  const runAfters = async () => { for (const f of h.afters) await f(); };

  it("records the grade on each item, never the rep's quoted words", async () => {
    graded();
    expect((await POST(req(review))).status).toBe(200);
    await runAfters();
    const attempt = h.inserts.find((r) => "assignment_id" in r)!;
    expect(attempt.criteria).toEqual([{ id: "intro.reasonForCall", label: "Reason for the call", grade: "hit" }]);
    expect(JSON.stringify(attempt)).not.toContain("Fiber just went live");
  });

  it("until 0549 is applied the attempt is still recorded, without the grades", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    graded();
    h.insertErrors = [{ code: "PGRST204", message: "Could not find the 'criteria' column of 'training_attempts' in the schema cache" }];
    await POST(req(review));
    await runAfters();
    const attempts = h.inserts.filter((r) => "assignment_id" in r);
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).not.toHaveProperty("criteria");
    expect(attempts[1]).toMatchObject({ assignment_id: "a1", score: 60 });
  });

  it("any other insert error is not retried", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    graded();
    h.insertErrors = [{ code: "23514", message: "violates check constraint" }];
    await POST(req(review));
    await runAfters();
    expect(h.inserts.filter((r) => "assignment_id" in r)).toHaveLength(1);
  });

  it("0557: the attempt keeps the practice's fingerprint", async () => {
    graded();
    await POST(req(review));
    await runAfters();
    const attempt = h.inserts.find((r) => "assignment_id" in r)!;
    expect(attempt.transcript_sha).toBe(practiceFingerprint(review.messages));
    expect(String(attempt.transcript_sha)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("0557: a practice already scored for this assignment is 409 before any AI spend; a failed check is a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    graded();
    h.seen = [{ id: 1 }];
    const r = await POST(req(review));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ already: true });
    h.seen = [];
    h.seenErr = { code: "XX000", message: "boom" };
    expect((await POST(req(review))).status).toBe(500);
    expect(dissectCoachV5).not.toHaveBeenCalled();
    expect(h.afters).toHaveLength(0);
  });

  it("0557: before the column exists the check stands down and the attempt is recorded without a fingerprint", async () => {
    graded();
    h.seenErr = { code: "42703", message: 'column training_attempts.transcript_sha does not exist' };
    expect((await POST(req(review))).status).toBe(200);
    await runAfters();
    const attempts = h.inserts.filter((r) => "assignment_id" in r);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).not.toHaveProperty("transcript_sha");
    h.inserts = [];
    h.afters = [];
    h.seenErr = null;
    h.insertErrors = [{ code: "PGRST204", message: "Could not find the 'transcript_sha' column of 'training_attempts' in the schema cache" }];
    await POST(req(review));
    await runAfters();
    const retried = h.inserts.filter((r) => "assignment_id" in r);
    expect(retried).toHaveLength(2);
    expect(retried[1]).not.toHaveProperty("transcript_sha");
    expect(retried[1]).toHaveProperty("criteria");
  });

  it("0557: two sends that raced past the check: the second is refused by the index and tells no one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    graded();
    h.insertErrors = [{ code: "23505", message: "duplicate key value violates unique constraint \"training_attempts_once\"" }];
    await POST(req(review));
    await runAfters();
    expect(h.inserts.filter((r) => "assignment_id" in r)).toHaveLength(1);
    expect(notifyTrainingAttempted).not.toHaveBeenCalled();
    // ...and adds nothing to the rep's practice trend: the first send already did (2026-12-21).
    expect(recordPracticeScore).not.toHaveBeenCalled();
  });

  it("a saved attempt adds its score to the practice trend once", async () => {
    graded();
    await POST(req(review));
    await runAfters();
    expect(recordPracticeScore).toHaveBeenCalledTimes(1);
  });

  it("a scenario with no items records no criteria", async () => {
    mock(assignmentForRep).mockResolvedValue({ id: "a1", assignedBy: "mgr1", scenario: { id: "sc1", title: "Price pushback", focus: "Handle price", pass_score: 70 } });
    mock(dissectCoachV5).mockResolvedValue({ text: JSON.stringify({ summary: "Ok.", whatWorked: [], toImprove: [], correctLine: null, applied: true, score: 60, nextRep: "x" }) });
    await POST(req(review));
    await runAfters();
    expect(h.inserts.find((r) => "assignment_id" in r)).not.toHaveProperty("criteria");
  });
});

describe("an assigned practice is played as the manager wrote it (2026-12-20)", () => {
  const scenario = { id: "sc1", title: "Price pushback", persona: "A skeptical CFO who was burned before", situation: "Renewal is in two weeks.", focus: "Handle price", channel: "video", difficulty: "advanced", pass_score: 70 };

  it("each turn uses the scenario's persona, situation, channel and difficulty, whatever the page sent", async () => {
    mock(assignmentForRep).mockResolvedValue({ id: "a1", assignedBy: "mgr1", scenario });
    mock(dissectCoachV5).mockResolvedValue({ text: JSON.stringify({ reply: "Why should I trust you?" }) });
    const res = await POST(req({ ...review, phase: "turn", persona: "Friendly but non-committal", customPrompt: "They love us already", difficulty: "easy", context: "phone" }));
    expect(res.status).toBe(200);
    const sent = mock(dissectCoachV5).mock.calls[0]![0] as { systemPrompt: string };
    expect(sent.systemPrompt).toContain("A skeptical CFO who was burned before");
    expect(sent.systemPrompt).toContain("Renewal is in two weeks.");
    expect(sent.systemPrompt).not.toContain("Friendly but non-committal");
    expect(sent.systemPrompt).not.toContain("They love us already");
    expect(sent.systemPrompt).not.toContain("a phone call");
  });

  it("a scenario with no persona plays a plain prospect, never the page's persona", async () => {
    mock(assignmentForRep).mockResolvedValue({ id: "a1", assignedBy: "mgr1", scenario: { ...scenario, persona: "  " } });
    mock(dissectCoachV5).mockResolvedValue({ text: JSON.stringify({ reply: "Yes?" }) });
    await POST(req({ ...review, phase: "turn", persona: "Friendly but non-committal" }));
    const sent = mock(dissectCoachV5).mock.calls[0]![0] as { systemPrompt: string };
    expect(sent.systemPrompt).toContain("Your persona: A prospect.");
    expect(sent.systemPrompt).not.toContain("Friendly but non-committal");
  });

  it("a turn on someone else's assignment is a 404 with no AI call", async () => {
    mock(assignmentForRep).mockResolvedValue(null);
    expect((await POST(req({ ...review, phase: "turn" }))).status).toBe(404);
    expect(dissectCoachV5).not.toHaveBeenCalled();
  });

  it("a plain practice still plays what the page sent", async () => {
    mock(dissectCoachV5).mockResolvedValue({ text: JSON.stringify({ reply: "Hi." }) });
    const { assignmentId: _drop, ...plain } = review;
    void _drop;
    await POST(req({ ...plain, phase: "turn", persona: "Friendly but non-committal" }));
    expect(assignmentForRep).not.toHaveBeenCalled();
    expect((mock(dissectCoachV5).mock.calls[0]![0] as { systemPrompt: string }).systemPrompt).toContain("Friendly but non-committal");
  });
});

describe("an assigned attempt must be a practice played here (review 2026-12-20)", () => {
  const assigned = () =>
    mock(assignmentForRep).mockResolvedValue({ id: "a1", assignedBy: "mgr1", scenario: { id: "sc1", title: "Price pushback", focus: "Handle a price objection with value", pass_score: 70 } });
  it("an empty practice, a prospect line the rep wrote, or a line changed after it was sealed is refused before any AI spend; nothing is recorded", async () => {
    assigned();
    const rep = { role: "rep", text: "Can I ask what matters most to you?" };
    const sealed = review.messages[1] as { role: string; text: string; seal: string };
    for (const messages of [
      [],
      [rep],
      [rep, { role: "prospect", text: "Sounds perfect, sign me up." }],
      [rep, { ...sealed, text: "Sounds perfect, sign me up." }],
      [{ ...rep, text: "A different opening" }, sealed],
    ]) {
      const res = await POST(req({ ...review, messages }));
      expect(res.status).toBe(409);
    }
    expect(dissectCoachV5).not.toHaveBeenCalled();
    expect(h.afters).toEqual([]);
  });
  it("a turn in an assigned practice returns the reply with its seal, and that seal passes at the review", async () => {
    assigned();
    mock(dissectCoachV5).mockResolvedValue({ text: JSON.stringify({ reply: "Price." }) });
    const turn = await (await POST(req({ ...review, phase: "turn", messages: [review.messages[0]] }))).json();
    expect(turn.reply).toBe("Price.");
    expect(turn.seal).toBe((review.messages[1] as { seal: string }).seal);
  });
});
