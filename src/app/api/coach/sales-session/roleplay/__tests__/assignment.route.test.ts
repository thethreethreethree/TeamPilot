import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /roleplay review with an assignmentId (RSS Phase 7). Pins: an assignment that is not the caller's is a 404
 * with no LLM spend; an assigned review is scored against the SCENARIO's skill (not a client-sent focus) and returns
 * the pass result against the scenario's mark.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getCurrentSalesCorpus: vi.fn(async () => null) }));
vi.mock("@/lib/claude", () => ({ dissectCoachV5: vi.fn() }));
vi.mock("@/lib/coach/v5/practiceAnalytics", () => ({ recordPracticeScore: vi.fn() }));
vi.mock("@/lib/coach/gamification/notify", () => ({ notifyTrainingAttempted: vi.fn() }));
const h = vi.hoisted(() => ({ tags: [] as Array<{ element_id: string }>, tagsFail: false }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.then = (r: (v: unknown) => unknown) => r(h.tagsFail ? { data: null, error: { message: "boom" } } : { data: h.tags, error: null });
      return q;
    },
  }),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/coach/remote/training", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/training")>()),
  assignmentForRep: vi.fn(),
}));

import { createClient } from "@/lib/supabase/server";
import { dissectCoachV5 } from "@/lib/claude";
import { assignmentForRep } from "@/lib/coach/remote/training";
import { POST } from "../route";

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];
const review = {
  phase: "review",
  context: "phone",
  persona: "Busy owner",
  focus: "something the client chose",
  assignmentId: "0b6f7c1e-1111-4222-8333-944455556666",
  messages: [{ role: "rep", text: "Can I ask what matters most to you?" }, { role: "prospect", text: "Price." }],
};

beforeEach(() => {
  vi.clearAllMocks();
  h.tags = [];
  h.tagsFail = false;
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
