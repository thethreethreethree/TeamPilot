import { describe, it, expect } from "vitest";
import {
  agentDraftRunKey,
  agentRunKey,
  askAccountsRunKey,
  askPipelineRunKey,
  askRunKey,
  battlecardRunKey,
  courseDraftRunKey,
  dealDraftRunKey,
  detractorsRunKey,
  engageDraftRunKey,
  flowDraftRunKey,
  rephraseRunKey,
  scenarioDraftRunKey,
  topicDecisionRunKey,
} from "../askRunKey";

/**
 * The run claim's keys (sweep 2026-12-25). once_claims.key is 1 to 200 characters: a longer key fails the insert,
 * and withAiRunClaim then refuses every run with a 503. Each key is its kind, the asker's id and one sha256, so the
 * longest possible one, built here from the longest ids and values a route accepts, stays well inside. Each field that
 * makes a run distinct changes the key; the same run, written another way, does not. No customer words in a key.
 */
const U = "ffffffff-ffff-4fff-bfff-ffffffffffff";
const ID = "eeeeeeee-eeee-4eee-beee-eeeeeeeeeeee";
const ID2 = "dddddddd-dddd-4ddd-bddd-dddddddddddd";
const LONG = "x".repeat(2000);
const many = (n: number) => Array.from({ length: n }, (_, i) => `${String(i).padStart(8, "0")}-eeee-4eee-beee-eeeeeeeeeeee`);
const HASHED = /^[a-z-]+:[0-9a-f-]{36}:[0-9a-f]{64}$/;

describe("run claim keys fit once_claims (200 characters at most)", () => {
  it("the longest key of every kind is at most 200 characters, and holds ids and a hash only", () => {
    const keys = [
      askRunKey(U, { question: LONG, sessionIds: many(50), chatId: ID, deep: true, notes: LONG, scope: { kind: "contact", id: ID } }),
      agentRunKey(U, ID, many(10)),
      engageDraftRunKey(U, { enrolmentId: ID, sessionId: ID2 }),
      battlecardRunKey(U, { competitor: "x".repeat(80), sessionIds: many(10) }),
      detractorsRunKey(U, { dealId: ID, guess: "x".repeat(200) }),
      ...(["pre-meeting", "renewal", "rescue"] as const).map((k) => dealDraftRunKey(U, k, { dealId: ID, contactId: ID2 })),
      askAccountsRunKey(U, { question: LONG.slice(0, 1000), scope: "team", ids: many(2000), history: Array.from({ length: 4 }, () => ({ question: LONG.slice(0, 1000), answer: LONG })) }),
      askPipelineRunKey(U, { question: LONG.slice(0, 1000), repId: ID, today: "2026-12-31", history: Array.from({ length: 4 }, () => ({ question: LONG.slice(0, 1000), answer: LONG })) }),
      // sweep 2026-12-26: the drafts and the tone rewrite, at the longest each route accepts.
      agentDraftRunKey(U, LONG.slice(0, 1000)),
      flowDraftRunKey(U, LONG.slice(0, 1000)),
      rephraseRunKey(U, { text: "x".repeat(4000), tone: "friendlier" }),
      courseDraftRunKey(U, { source: "x".repeat(20_000), topic: "x".repeat(200) }),
      scenarioDraftRunKey(U, ID),
    ];
    for (const k of keys) {
      expect(k.length).toBeLessThanOrEqual(200);
      expect(k).not.toContain("xxx");
    }
    for (const k of keys.slice(2)) expect(k).toMatch(HASHED);
    // The new kinds' longest is 119; the agent key (two ids and a hash) is 144.
    expect(Math.max(...keys.slice(2).map((k) => k.length))).toBe("pre-meeting-draft:".length + 36 + 1 + 64);
    expect(keys[1]!.length).toBe(144);
    // The new kinds' longest, "scenario-draft:", is 116 (sweep 2026-12-26).
    expect(Math.max(...keys.slice(-5).map((k) => k.length))).toBe("scenario-draft:".length + 36 + 1 + 64);
  });
  it("the decision dialogue's key is the dialogue's id only: 51 characters (sweep 2026-12-26)", () => {
    const k = topicDecisionRunKey(ID);
    expect(k).toBe(`topic-decision:${ID}`);
    expect(k.length).toBe(51);
  });
});

describe("each field that makes a run distinct changes its key", () => {
  it("engage draft: the step and the call", () => {
    const a = engageDraftRunKey(U, { enrolmentId: ID, sessionId: ID2 });
    expect(engageDraftRunKey(U, { enrolmentId: ID, sessionId: ID2 })).toBe(a);
    expect(engageDraftRunKey(ID, { enrolmentId: ID, sessionId: ID2 })).not.toBe(a);
    expect(engageDraftRunKey(U, { enrolmentId: ID2, sessionId: ID2 })).not.toBe(a);
    expect(engageDraftRunKey(U, { enrolmentId: ID, sessionId: ID })).not.toBe(a);
  });
  it("battlecard: the competitor (spacing and case as the Market page groups it) and the calls (order and repeats ignored)", () => {
    const a = battlecardRunKey(U, { competitor: "Spectrum", sessionIds: ["s1", "s2"] });
    expect(battlecardRunKey(U, { competitor: " spectrum ", sessionIds: ["s2", "s1", "s1"] })).toBe(a);
    expect(battlecardRunKey(U, { competitor: "Comcast", sessionIds: ["s1", "s2"] })).not.toBe(a);
    expect(battlecardRunKey(U, { competitor: "Spectrum", sessionIds: ["s1"] })).not.toBe(a);
    expect(battlecardRunKey(ID, { competitor: "Spectrum", sessionIds: ["s1", "s2"] })).not.toBe(a);
  });
  it("detractors: the deal and the guess (no guess and a blank one are the same)", () => {
    const a = detractorsRunKey(U, { dealId: ID, guess: "Lee" });
    expect(detractorsRunKey(U, { dealId: ID, guess: " Lee " })).toBe(a);
    expect(detractorsRunKey(U, { dealId: ID, guess: "Kim" })).not.toBe(a);
    expect(detractorsRunKey(U, { dealId: ID2, guess: "Lee" })).not.toBe(a);
    expect(detractorsRunKey(U, { dealId: ID, guess: null })).toBe(detractorsRunKey(U, { dealId: ID, guess: "  " }));
  });
  it("deal drafts: the kind, the deal and the contact", () => {
    const a = dealDraftRunKey(U, "rescue", { dealId: ID, contactId: ID2 });
    expect(a.startsWith("rescue-draft:")).toBe(true);
    expect(dealDraftRunKey(U, "renewal", { dealId: ID, contactId: ID2 })).not.toBe(a);
    expect(dealDraftRunKey(U, "rescue", { dealId: ID2, contactId: ID2 })).not.toBe(a);
    expect(dealDraftRunKey(U, "rescue", { dealId: ID, contactId: null })).not.toBe(a);
  });
  it("accounts Ask: the question, the scope, the accounts (order and repeats ignored) and the thread", () => {
    const h = [{ question: "q", answer: "a" }];
    const a = askAccountsRunKey(U, { question: "Which?", scope: "team", ids: [ID, ID2], history: h });
    expect(askAccountsRunKey(U, { question: " Which? ", scope: "team", ids: [ID2, ID, ID], history: h })).toBe(a);
    expect(askAccountsRunKey(U, { question: "Who?", scope: "team", ids: [ID, ID2], history: h })).not.toBe(a);
    expect(askAccountsRunKey(U, { question: "Which?", scope: "mine", ids: [ID, ID2], history: h })).not.toBe(a);
    expect(askAccountsRunKey(U, { question: "Which?", scope: "team", ids: null, history: h })).not.toBe(a);
    expect(askAccountsRunKey(U, { question: "Which?", scope: "team", ids: [ID, ID2], history: [] })).not.toBe(a);
  });
  it("pipeline Ask: the question, whose pipeline, the day and the thread", () => {
    const h = [{ question: "q", answer: "a" }];
    const a = askPipelineRunKey(U, { question: "Risk?", repId: ID, today: "2026-12-16", history: h });
    expect(askPipelineRunKey(U, { question: " Risk? ", repId: ID, today: "2026-12-16", history: h })).toBe(a);
    expect(askPipelineRunKey(U, { question: "Late?", repId: ID, today: "2026-12-16", history: h })).not.toBe(a);
    expect(askPipelineRunKey(U, { question: "Risk?", repId: null, today: "2026-12-16", history: h })).not.toBe(a);
    expect(askPipelineRunKey(U, { question: "Risk?", repId: ID, today: "2026-12-17", history: h })).not.toBe(a);
    expect(askPipelineRunKey(U, { question: "Risk?", repId: ID, today: "2026-12-16", history: [] })).not.toBe(a);
  });
  it("agent and flow drafts: the asker and the words (spacing at the ends ignored)", () => {
    for (const f of [agentDraftRunKey, flowDraftRunKey]) {
      const a = f(U, "three emails after a demo");
      expect(f(U, "  three emails after a demo ")).toBe(a);
      expect(f(U, "two calls after a demo")).not.toBe(a);
      expect(f(ID, "three emails after a demo")).not.toBe(a);
    }
    expect(agentDraftRunKey(U, "same words")).not.toBe(flowDraftRunKey(U, "same words"));
  });
  it("rephrase: the text and the tone", () => {
    const a = rephraseRunKey(U, { text: "Hi Sam, the plan is $65.", tone: "direct" });
    expect(rephraseRunKey(U, { text: " Hi Sam, the plan is $65. ", tone: "direct" })).toBe(a);
    expect(rephraseRunKey(U, { text: "Hi Sam, the plan is $65.", tone: "shorter" })).not.toBe(a);
    expect(rephraseRunKey(U, { text: "Hi Sam, the plan is $49.", tone: "direct" })).not.toBe(a);
    expect(rephraseRunKey(ID, { text: "Hi Sam, the plan is $65.", tone: "direct" })).not.toBe(a);
  });
  it("course draft: the material and the focus (no focus and a blank one are the same)", () => {
    const a = courseDraftRunKey(U, { source: "material", topic: "openings" });
    expect(courseDraftRunKey(U, { source: " material ", topic: " openings " })).toBe(a);
    expect(courseDraftRunKey(U, { source: "other material", topic: "openings" })).not.toBe(a);
    expect(courseDraftRunKey(U, { source: "material", topic: "closing" })).not.toBe(a);
    expect(courseDraftRunKey(U, { source: "material", topic: null })).toBe(courseDraftRunKey(U, { source: "material", topic: "  " }));
    expect(courseDraftRunKey(ID, { source: "material", topic: "openings" })).not.toBe(a);
  });
  it("scenario draft: the call; decision dialogue: the dialogue", () => {
    const a = scenarioDraftRunKey(U, ID);
    expect(scenarioDraftRunKey(U, ID2)).not.toBe(a);
    expect(scenarioDraftRunKey(ID2, ID)).not.toBe(a);
    expect(topicDecisionRunKey(ID2)).not.toBe(topicDecisionRunKey(ID));
  });
});
