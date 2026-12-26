import { createHash } from "node:crypto";

/**
 * The run claim's keys for nine web AI runs whose answer is never saved (sweep 2026-12-26): the daily briefing, a
 * Decision Dialogue reply, a C.A.R.E dissect or summary, a chat summary, an outside view, a ripple trace, a pasted
 * dissect and a time-off proposal. A second press while the first was still running found nothing stored and paid
 * again; each route now holds (ai_run, this key) while it runs (aiRunClaim). Each key is the run's kind, the asker's id
 * and ONE sha256 of what makes the run distinct. once_claims keys are 200 characters at most (0567) and hold ids and a
 * hash only, never a customer's or a person's words, so every text is inside the hash. The longest,
 * "decision-dialogue:" with a uuid and a hash, is 119. Pure.
 */
export type WebRunKind =
  | "briefing"
  | "decision-dialogue"
  | "care-dissect"
  | "care-summarize"
  | "chat-summarize"
  | "outside-view"
  | "ripple-trace"
  | "dissect-analyze"
  | "timeoff-proposal";

function webRunKey(kind: WebRunKind, userId: string, parts: unknown[]): string {
  return `${kind}:${userId}:${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`;
}

/** The daily briefing: the company context the dashboard sent, which is the whole prompt. */
export function briefingRunKey(userId: string, context: string): string {
  return webRunKey("briefing", userId, [context]);
}

/** A Decision Dialogue reply: the situation, the person's diagnosis and their proposal. */
export function decisionDialogueRunKey(userId: string, run: { situation: string; userDiagnosis: string; userProposal: string }): string {
  return webRunKey("decision-dialogue", userId, [run.situation.trim(), run.userDiagnosis.trim(), run.userProposal.trim()]);
}

/** A C.A.R.E conversation's dissect or summary: the conversation and its newest message the model reads (null for none). */
export function careToolRunKey(userId: string, tool: "dissect" | "summarize", run: { conversationId: string; lastMessageId: string | null }): string {
  return webRunKey(tool === "dissect" ? "care-dissect" : "care-summarize", userId, [run.conversationId, run.lastMessageId]);
}

/** A chat topic's summary: the prompt the route builds (the topic and every message), so a new message is a new key. */
export function chatSummarizeRunKey(userId: string, prompt: string): string {
  return webRunKey("chat-summarize", userId, [prompt]);
}

/** Outside views: the person's current read, the evidence summary and how many readings. */
export function outsideViewRunKey(userId: string, run: { currentRead: string; evidenceSummary: string; count: number }): string {
  return webRunKey("outside-view", userId, [run.currentRead.trim(), run.evidenceSummary.trim(), run.count]);
}

/** A ripple trace: the problem, its diagnosis, the candidate action and the context. */
export function rippleTraceRunKey(userId: string, run: { problemTitle: string; diagnosis: string; candidateAction: string; contextSummary: string }): string {
  return webRunKey("ripple-trace", userId, [run.problemTitle.trim(), run.diagnosis.trim(), run.candidateAction.trim(), run.contextSummary.trim()]);
}

/** A pasted conversation's dissect: the pasted text. */
export function dissectAnalyzeRunKey(userId: string, content: string): string {
  return webRunKey("dissect-analyze", userId, [content.trim()]);
}

/** A time-off request's advisory proposal: the person and the days (the request has no id until it is recorded). */
export function timeoffProposalRunKey(userId: string, run: { employeeId: string; start: string; end: string }): string {
  return webRunKey("timeoff-proposal", userId, [run.employeeId, run.start, run.end]);
}
