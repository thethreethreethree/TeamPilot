import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  briefingRunKey,
  careToolRunKey,
  chatSummarizeRunKey,
  decisionDialogueRunKey,
  dissectAnalyzeRunKey,
  outsideViewRunKey,
  rippleTraceRunKey,
  timeoffProposalRunKey,
} from "../webRunKeys";

/**
 * The nine web runs' claim keys (sweep 2026-12-26): kind, asker, one sha256. once_claims holds ids and a hash only,
 * never a person's words, and a key is at most the length 0567 allows (read from the migration, not restated).
 */
const KEY_MAX = Number(
  /length\(key\) between 1 and (\d+)/.exec(readFileSync(path.resolve(__dirname, "../../../../supabase/migrations/0567_once_claims.sql"), "utf8"))![1],
);
const U = "11111111-1111-4111-8111-111111111111";
const LONG = "The customer said their invoice was wrong ".repeat(500);

const CASES: Array<{ kind: string; key: string; other: string; words: string[] }> = [
  { kind: "briefing", key: briefingRunKey(U, `{"companyName":"Acme","tasks":["${LONG}"]}`), other: briefingRunKey(U, '{"companyName":"Acme","tasks":[]}'), words: ["Acme", "invoice"] },
  {
    kind: "decision-dialogue",
    key: decisionDialogueRunKey(U, { situation: LONG, userDiagnosis: "One owner holds both.", userProposal: "Split the owners." }),
    other: decisionDialogueRunKey(U, { situation: LONG, userDiagnosis: "One owner holds both.", userProposal: "Hire someone." }),
    words: ["invoice", "owner", "Split"],
  },
  {
    kind: "care-dissect",
    key: careToolRunKey(U, "dissect", { conversationId: "c-1", lastMessageId: "m-2" }),
    other: careToolRunKey(U, "dissect", { conversationId: "c-1", lastMessageId: "m-3" }),
    words: ["c-1", "m-2"],
  },
  {
    kind: "care-summarize",
    key: careToolRunKey(U, "summarize", { conversationId: "c-1", lastMessageId: null }),
    other: careToolRunKey(U, "summarize", { conversationId: "c-2", lastMessageId: null }),
    words: ["c-1"],
  },
  { kind: "chat-summarize", key: chatSummarizeRunKey(U, `Topic: Launch\n${LONG}`), other: chatSummarizeRunKey(U, "Topic: Launch\n1. Sam: hi"), words: ["Launch", "invoice"] },
  {
    kind: "outside-view",
    key: outsideViewRunKey(U, { currentRead: LONG, evidenceSummary: "three late reviews", count: 3 }),
    other: outsideViewRunKey(U, { currentRead: LONG, evidenceSummary: "three late reviews", count: 4 }),
    words: ["invoice", "reviews"],
  },
  {
    kind: "ripple-trace",
    key: rippleTraceRunKey(U, { problemTitle: "Late reviews", diagnosis: LONG, candidateAction: "Add a reviewer", contextSummary: "" }),
    other: rippleTraceRunKey(U, { problemTitle: "Late reviews", diagnosis: LONG, candidateAction: "Remove a reviewer", contextSummary: "" }),
    words: ["reviews", "invoice", "reviewer"],
  },
  { kind: "dissect-analyze", key: dissectAnalyzeRunKey(U, LONG), other: dissectAnalyzeRunKey(U, `${LONG} B: no.`), words: ["invoice", "customer"] },
  {
    kind: "timeoff-proposal",
    key: timeoffProposalRunKey(U, { employeeId: "e-1", start: "2026-08-21", end: "2026-08-22" }),
    other: timeoffProposalRunKey(U, { employeeId: "e-1", start: "2026-08-21", end: "2026-08-23" }),
    words: ["e-1", "2026-08-21"],
  },
];

describe.each(CASES)("$kind run key", (c) => {
  it("is the kind, the asker and a sha256, within once_claims' limit, with no words of the request", () => {
    expect(c.key).toMatch(new RegExp(`^${c.kind}:${U}:[0-9a-f]{64}$`));
    expect(c.key.length).toBeLessThanOrEqual(KEY_MAX);
    for (const w of c.words) expect(c.key).not.toContain(w);
  });
  it("another run is another key, and another asker is another key", () => {
    expect(c.other).not.toBe(c.key);
    expect(c.key.replace(U, "x")).not.toBe(c.key);
  });
});

describe("run keys are stable", () => {
  it("the same run gives the same key, and spaces around the words do not make a new one", () => {
    expect(dissectAnalyzeRunKey(U, " A: hi ")).toBe(dissectAnalyzeRunKey(U, "A: hi"));
    expect(decisionDialogueRunKey(U, { situation: "s ", userDiagnosis: "d", userProposal: "p" })).toBe(decisionDialogueRunKey(U, { situation: "s", userDiagnosis: "d", userProposal: "p" }));
  });
  it("the longest kind with a uuid asker is 119 characters", () => {
    expect(decisionDialogueRunKey(U, { situation: "s", userDiagnosis: "d", userProposal: "p" })).toHaveLength(119);
  });
});
