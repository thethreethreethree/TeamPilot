import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Nine web AI runs whose answer is never saved (sweep 2026-12-26). Each holds a run claim (ai_run, its key) while the
 * paid step runs, through the real withAiRunClaim (or claimAiRunStream for the two streams) over an in-memory
 * once_claims: a second press while the first is still running gets the 409 busy answer and pays for nothing, the paid
 * helper runs once, and once the first run ends the claim is given back so the next press runs. Each key is the run's
 * kind, the asker's id and a sha256: no words from the request, and within once_claims' limit (0567).
 */
const st = vi.hoisted(() => ({
  pending: [] as Array<() => void>,
  fail: null as null | Error,
  thread: [
    { id: "m1", isInternalNote: false, authorType: "customer", body: "My invoice is wrong" },
    { id: "m2", isInternalNote: false, authorType: "agent", body: "Looking now" },
    { id: "m3", isInternalNote: true, authorType: "agent", body: "note to self" },
  ] as Array<Record<string, unknown>>,
  extra: [] as Array<Record<string, unknown>>,
}));
const wait = () => new Promise<void>((r) => st.pending.push(r));
const openAll = () => {
  for (const r of st.pending.splice(0)) r();
};
const ai = vi.hoisted(() => ({
  dialogue: vi.fn(), outside: vi.fn(), ripple: vi.fn(), dissect: vi.fn(), care: vi.fn(), proposal: vi.fn(), stream: vi.fn(),
}));

vi.mock("@/lib/coach/remote/onceClaims", async () => (await import("@/test/onceClaimsMemory")).onceClaimsMemory);
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ tag: "admin" }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "11111111-1111-4111-8111-111111111111" } } }) } }),
}));
vi.mock("@/lib/supabase/auth-helpers", () => ({
  getCurrentCompanyId: async () => "co1",
  getCurrentAuthContext: async () => ({ userId: "11111111-1111-4111-8111-111111111111", companyId: "co1", role: "admin", isAdmin: true }),
}));
vi.mock("@/lib/api/careAgentAuth", () => ({
  requireCareAgent: async () => ({ ok: true, sb: {}, agentId: "11111111-1111-4111-8111-111111111111", isAdmin: false, isAgent: true, companyId: "co1" }),
}));
vi.mock("@/lib/data/care", () => ({
  fetchAgentConversation: async () => ({ conversation: { companyId: "co1" }, messages: [...st.thread, ...st.extra] }),
  formatVisibleThreadForPrompt: () => "Customer: My invoice is wrong\nAgent: Looking now",
  findSimilarResolutions: async () => [],
}));
vi.mock("@/lib/care/knowledgeDocs", () => ({ getAgentGroundingForCompany: async () => "" }));
vi.mock("@/lib/care/toolPrompts", () => ({ SUMMARIZE_SYSTEM: "" }));
vi.mock("@/lib/experience/mode", () => ({ getExperienceMode: async () => "expert" }));
vi.mock("@/lib/claude", () => ({ proposeDecisionDialogue: ai.dialogue, generateCareReply: ai.care, DAILY_QUESTIONS_SYSTEM_PROMPT: "" }));
vi.mock("@/lib/llm/decisionDialogue", () => ({ DIALOGUE_INCOMPLETE: "incomplete", parseDecisionDialogue: () => ({ engagement: "e" }) }));
vi.mock("@/lib/diagnosis/outsideView", () => ({ generateOutsideViews: ai.outside }));
vi.mock("@/lib/diagnosis/rippleTrace", () => ({ traceRipples: ai.ripple }));
vi.mock("@/lib/dissect/engine", async (orig) => ({ ...(await orig<object>()), generateConversationDissect: ai.dissect }));
vi.mock("@/lib/schedule/ai", () => ({ generateProposal: ai.proposal }));
vi.mock("@/lib/supabase/paginate", () => ({ fetchAllPaged: async () => [] }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: async () => ({ workweekStart: 1 }) }));
vi.mock("@/lib/schedule/evalContext", () => ({ buildEvalContext: () => ({}) }));
vi.mock("@/lib/schedule/authority", () => ({
  evaluateChange: () => ({ approvable: true, autoApprovable: false, violations: [{ kind: "coverage", shiftId: "S1" }], reason: "short" }),
}));
vi.mock("@/lib/schedule/resolution", () => ({ findResolutions: () => [{ employeeId: "v", name: "Vera", currentHours: 10 }] }));
vi.mock("@/lib/brain", () => ({ runBrainStream: ai.stream }));
vi.mock("@/lib/llm", () => ({ llmStream: vi.fn() }));

import { claimStore, resetClaims } from "@/test/onceClaimsMemory";
import { LlmError } from "@/lib/llm/errors";
import { POST as decisionDialogue } from "../ai/decision-dialogue/route";
import { POST as outsideView } from "../diagnosis/outside-view/route";
import { POST as rippleTrace } from "../diagnosis/ripple-trace/route";
import { POST as dissectAnalyze } from "../dissect/analyze/route";
import { POST as careDissect } from "../care/agent/conversations/[id]/dissect/route";
import { POST as careSummarize } from "../care/agent/conversations/[id]/summarize/route";
import { POST as timeoffEvaluate } from "../schedule/timeoff/evaluate/route";
import { POST as briefingStream } from "../ai/briefing/stream/route";
import { POST as chatSummarize } from "../chat/summarize/route";

const U = "11111111-1111-4111-8111-111111111111";
const CONV = "22222222-2222-4222-8222-222222222222";
const EMP = "33333333-3333-4333-8333-333333333333";
// once_claims' own limit, read from the migration that made the table, not restated here.
const KEY_MAX = Number(
  /length\(key\) between 1 and (\d+)/.exec(readFileSync(path.resolve(__dirname, "../../../../supabase/migrations/0567_once_claims.sql"), "utf8"))![1],
);

const req = (body: unknown) =>
  new Request("http://t/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never;
const conv = { params: Promise.resolve({ id: CONV }) };

type Case = { name: string; kind: string; press: () => Promise<Response>; fn: ReturnType<typeof vi.fn>; words: string[]; stream?: boolean };
const CASES: Case[] = [
  {
    name: "Decision Dialogue", kind: "decision-dialogue", fn: ai.dialogue, words: ["blocked", "owner", "Split"],
    press: () => decisionDialogue(req({ situation: "Two tasks are blocked for a week now.", userDiagnosis: "One owner holds both of the tasks.", userProposal: "Split the owners between two people." })),
  },
  {
    name: "Outside View", kind: "outside-view", fn: ai.outside, words: ["deadlines", "reviews"],
    press: () => outsideView(req({ currentRead: "The team keeps missing deadlines on reviews.", evidenceSummary: "three late reviews" })),
  },
  {
    name: "Ripple Trace", kind: "ripple-trace", fn: ai.ripple, words: ["reviewer", "overloaded"],
    press: () => rippleTrace(req({ problemTitle: "Late reviews", diagnosis: "Reviews wait on one person who is overloaded every week, so they slip.", candidateAction: "Add a second reviewer" })),
  },
  {
    name: "Dissect analyze", kind: "dissect-analyze", fn: ai.dissect, words: ["deploy", "signed"],
    press: () => dissectAnalyze(req({ content: "A: we should ship the deploy today. B: not yet, nobody has signed off on it." })),
  },
  { name: "C.A.R.E dissect", kind: "care-dissect", fn: ai.dissect, words: ["invoice", CONV, "m2"], press: () => careDissect(req({}) as never, conv) },
  { name: "C.A.R.E summarize", kind: "care-summarize", fn: ai.care, words: ["invoice", CONV, "m2"], press: () => careSummarize(req({}) as never, conv) },
  { name: "Time-off evaluate", kind: "timeoff-proposal", fn: ai.proposal, words: [EMP, "2026-08-21"], press: () => timeoffEvaluate(req({ employeeId: EMP, start: "2026-08-21", end: "2026-08-21" })) },
  {
    name: "Briefing stream", kind: "briefing", fn: ai.stream, words: ["Acme", "Fix the roof"], stream: true,
    press: () => briefingStream(req({ tasks: [{ title: "Fix the roof" }], signalCount: 0, problemCount: 0, resolutionCount: 0, companyName: "Acme" })),
  },
  {
    name: "Chat summarize", kind: "chat-summarize", fn: ai.stream, words: ["Launch", "Friday"], stream: true,
    press: () => chatSummarize(req({ topic: { title: "Launch" }, messages: [{ author: "Sam", content: "Ship Friday?" }, { author: "Ana", content: "If QA signs off" }] })),
  },
];

beforeEach(() => {
  resetClaims();
  st.pending.length = 0;
  st.fail = null;
  st.extra = [];
  ai.dialogue.mockReset().mockImplementation(async () => (await wait(), { suppressed: false, text: "x", provider: "p", model: "m" }));
  ai.outside.mockReset().mockImplementation(async () => (await wait(), [{ framing: "f", whatItChallenges: "c", ifTrueThen: "t" }]));
  ai.ripple.mockReset().mockImplementation(async () => (await wait(), []));
  ai.dissect.mockReset().mockImplementation(async () => (await wait(), { hasSignal: false }));
  ai.care.mockReset().mockImplementation(async () => (await wait(), { suppressed: false, text: "A summary." }));
  ai.proposal.mockReset().mockImplementation(async () => (await wait(), "Recommend Vera."));
  ai.stream.mockReset().mockImplementation(() =>
    (async function* () {
      await wait();
      if (st.fail) throw st.fail;
      yield "{}";
      return { suppressed: false, gate: {} };
    })(),
  );
});

describe.each(CASES)("$name: one paid run at a time", (c) => {
  it("a second press while the first runs gets the 409 busy answer, the paid step runs once, and the next press after it runs", async () => {
    const first = c.press();
    await vi.waitFor(() => expect(c.fn).toHaveBeenCalledTimes(1));
    const second = await c.press();
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(c.fn).toHaveBeenCalledTimes(1);
    openAll();
    const done = await first;
    expect(done.status).toBe(200);
    // A stream's claim is held until the stream ends, not when the Response comes back.
    if (c.stream) {
      expect(claimStore.held.size).toBe(1);
      await done.text();
    }
    expect(claimStore.held.size).toBe(0);
    const third = c.press();
    await vi.waitFor(() => expect(c.fn).toHaveBeenCalledTimes(2));
    openAll();
    const after = await third;
    expect(after.status).toBe(200);
    if (c.stream) await after.text();
  });

  it("the key is the kind, the asker and a sha256: no words from the request, within once_claims' limit", async () => {
    const p = c.press();
    await vi.waitFor(() => expect(claimStore.claimed).toHaveLength(1));
    openAll();
    const res = await p;
    if (c.stream) await res.text();
    const key = claimStore.claimed[0]!;
    expect(key).toMatch(new RegExp(`^${c.kind}:${U}:[0-9a-f]{64}$`));
    expect(key.length).toBeLessThanOrEqual(KEY_MAX);
    for (const w of c.words) expect(key).not.toContain(w);
  });
});

describe("a C.A.R.E key moves with the newest message the model reads", () => {
  for (const [name, press] of [["dissect", () => careDissect(req({}) as never, conv)], ["summarize", () => careSummarize(req({}) as never, conv)]] as const) {
    it(`${name}: a new customer message is a new run; an internal note is not`, async () => {
      const keyNow = async () => {
        const before = claimStore.claimed.length;
        const p = press();
        await vi.waitFor(() => expect(claimStore.claimed.length).toBe(before + 1));
        openAll();
        await p;
        return claimStore.claimed.at(-1)!;
      };
      const first = await keyNow();
      st.extra = [{ id: "m4", isInternalNote: true, authorType: "agent", body: "another note" }];
      expect(await keyNow()).toBe(first);
      st.extra = [{ id: "m5", isInternalNote: false, authorType: "customer", body: "Still wrong" }];
      expect(await keyNow()).not.toBe(first);
    });
  }
});

describe("the claim is given back however the run ends", () => {
  it("a paid step that throws gives it back, and the route answers its own error", async () => {
    ai.outside.mockReset().mockRejectedValueOnce(new LlmError({ kind: "timeout", provider: "deepseek", message: "down", status: 503 }));
    const res = await CASES[1]!.press();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(claimStore.held.size).toBe(0);
  });

  it("a stream that fails part-way gives it back, and says the route's sentence", async () => {
    st.fail = new Error("boom");
    const p = CASES[7]!.press();
    await vi.waitFor(() => expect(ai.stream).toHaveBeenCalledTimes(1));
    openAll();
    const text = await (await p).text();
    expect(text).toContain("event: error");
    expect(claimStore.held.size).toBe(0);
  });

  it("a reader that goes away mid-stream gives it back once the route sees it", async () => {
    const res = await (async () => {
      const p = CASES[8]!.press();
      await vi.waitFor(() => expect(ai.stream).toHaveBeenCalledTimes(1));
      return p;
    })();
    await res.body!.cancel();
    expect(claimStore.held.size).toBe(1);
    openAll();
    await vi.waitFor(() => expect(claimStore.held.size).toBe(0));
  });

  it("a time-off with no gap needs no proposal: no AI and no claim", async () => {
    const authority = await import("@/lib/schedule/authority");
    vi.spyOn(authority, "evaluateChange").mockReturnValueOnce({ approvable: true, autoApprovable: true, violations: [], reason: "fine" } as never);
    const res = await CASES[6]!.press();
    expect(res.status).toBe(200);
    expect((await res.json()).proposal).toBeNull();
    expect(ai.proposal).not.toHaveBeenCalled();
    expect(claimStore.claimed).toHaveLength(0);
  });
});
