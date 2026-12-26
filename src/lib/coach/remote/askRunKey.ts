import { createHash } from "node:crypto";

/**
 * The run claim's key for one Ask (Gong builder 4, C-AI-36). A second press of the same question on the same calls and
 * record, while the first is still being answered, found nothing stored yet and paid for a second answer. The Ask route
 * holds (ai_run, this key) while it answers (aiRunClaim.withAiRunClaim). once_claims keys hold ids only, never a
 * customer's words, so the question, the notes and the calls are a one-way hash beside the asker's id. A different
 * question, call set, record, chat, notes or deep choice is a different key: asking something else is never held. Pure.
 */
export function askRunKey(
  userId: string,
  ask: { question: string; sessionIds: string[]; chatId: string | null; deep: boolean; notes?: string; scope?: { kind: "deal" | "account" | "contact"; id: string } },
): string {
  const canonical = JSON.stringify([
    ask.question.trim(),
    [...new Set(ask.sessionIds)].sort(),
    ask.chatId,
    ask.deep,
    ask.notes?.trim() ?? null,
    ask.scope ? `${ask.scope.kind}:${ask.scope.id}` : null,
  ]);
  return `ask:${userId}:${createHash("sha256").update(canonical).digest("hex")}`;
}

/**
 * The run claim's key for one on-demand agent run (sweep 2026-12-25). A second press of the same agent on the same calls,
 * while the first is still running, found nothing stored (a run's answer is never saved) and paid for a second answer.
 * The asker's id, the agent's id and a one-way hash of the calls, sorted and de-duplicated: ids and a hash only. Another
 * agent, or another set of calls, is another key, so running something else is never held. Pure.
 */
export function agentRunKey(userId: string, agentId: string, sessionIds: string[]): string {
  const calls = JSON.stringify([...new Set(sessionIds)].sort());
  return `agent:${userId}:${agentId}:${createHash("sha256").update(calls).digest("hex")}`;
}

/**
 * The run claim's keys for the paid runs that save nothing (sweep 2026-12-25): a draft, a battlecard, a detractor read,
 * an accounts or pipeline Ask. A second press while the first was still running found nothing stored and paid again.
 * Each is the run's kind, the asker's id and ONE sha256 of what makes the run distinct (ids, a competitor's name, a
 * question): once_claims keys are 200 characters at most and hold ids only, never a customer's words. The longest,
 * "pre-meeting-draft:" with a uuid and a hash, is 119. Pure.
 */
type HashedRunKind =
  | "engage-draft"
  | "battlecard"
  | "detractors"
  | "pre-meeting-draft"
  | "renewal-draft"
  | "rescue-draft"
  | "ask-accounts"
  | "ask-pipeline"
  | "agent-draft"
  | "flow-draft"
  | "rephrase"
  | "course-draft"
  | "scenario-draft"
  | "debrief";
function hashedRunKey(kind: HashedRunKind, userId: string, parts: unknown[]): string {
  return `${kind}:${userId}:${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`;
}

/** An Engage email step drafted from the deal's newest call: the enrolment and the call it is written from. */
export function engageDraftRunKey(userId: string, run: { enrolmentId: string; sessionId: string }): string {
  return hashedRunKey("engage-draft", userId, [run.enrolmentId, run.sessionId]);
}

/** A battlecard: the competitor (as the Market page groups it) and the calls it is written from, sorted. */
export function battlecardRunKey(userId: string, run: { competitor: string; sessionIds: string[] }): string {
  return hashedRunKey("battlecard", userId, [run.competitor.trim().replace(/\s+/g, " ").toLowerCase(), [...new Set(run.sessionIds)].sort()]);
}

/** A deal's hidden-detractor read: the deal and the rep's guess. */
export function detractorsRunKey(userId: string, run: { dealId: string; guess: string | null }): string {
  return hashedRunKey("detractors", userId, [run.dealId, run.guess?.trim() || null]);
}

/** A deal's email draft (before the call, renewal or win it back): the deal and the contact it is written to. */
export function dealDraftRunKey(userId: string, kind: "pre-meeting" | "renewal" | "rescue", run: { dealId: string; contactId: string | null }): string {
  return hashedRunKey(`${kind}-draft`, userId, [run.dealId, run.contactId]);
}

/** An Ask across the accounts list: the question, whose accounts, the accounts on screen (sorted) and the thread so far. */
export function askAccountsRunKey(userId: string, run: { question: string; scope: "mine" | "team"; ids: string[] | null; history: unknown[] }): string {
  return hashedRunKey("ask-accounts", userId, [run.question.trim(), run.scope, run.ids ? [...new Set(run.ids)].sort() : null, run.history]);
}

/** An Ask across a pipeline: the question, whose pipeline (a rep's id, or the team), the day and the thread so far. */
export function askPipelineRunKey(userId: string, run: { question: string; repId: string | null; today: string | null; history: unknown[] }): string {
  return hashedRunKey("ask-pipeline", userId, [run.question.trim(), run.repId, run.today, run.history]);
}

/**
 * The drafts and the tone rewrite that save nothing (sweep 2026-12-26): an agent or a flow from a description, an email
 * in another tone, a course from pasted material, a practice scenario from a call. A second press while the first was
 * still running paid again. The same kind, asker and one sha256 as above; the longest, "scenario-draft:", is 116.
 */
/** An agent drafted from a manager's words: the words, trimmed (as the route reads them). */
export function agentDraftRunKey(userId: string, description: string): string {
  return hashedRunKey("agent-draft", userId, [description.trim()]);
}

/** A flow drafted from a description: the description, trimmed. */
export function flowDraftRunKey(userId: string, description: string): string {
  return hashedRunKey("flow-draft", userId, [description.trim()]);
}

/** An email rewritten in a tone: the text (trimmed, as the route reads it) and the tone. */
export function rephraseRunKey(userId: string, run: { text: string; tone: string }): string {
  return hashedRunKey("rephrase", userId, [run.text.trim(), run.tone]);
}

/** A course drafted from pasted material: the material and the focus (no focus and a blank one are the same). */
export function courseDraftRunKey(userId: string, run: { source: string; topic: string | null }): string {
  return hashedRunKey("course-draft", userId, [run.source.trim(), run.topic?.trim() || null]);
}

/** A practice scenario drafted from a call: the call. */
export function scenarioDraftRunKey(userId: string, sessionId: string): string {
  return hashedRunKey("scenario-draft", userId, [sessionId]);
}

/**
 * The System's response in an in-thread Decision Dialogue (sweep 2026-12-26): one per dialogue, whoever asks, because
 * the dialogue holds one response and the read before it is locked once it exists. The dialogue's id only: 51 characters.
 */
export function topicDecisionRunKey(decisionId: string): string {
  return `topic-decision:${decisionId}`;
}

/**
 * A rep's Meeting Debrief and the coach's paid answer to it (review round 49): the call and the rep's words, trimmed (as
 * the route reads them). The same words sent again while the first answer is being written are held; new words are
 * another key, so a rewritten debrief is never held. "debrief:" with a uuid and a hash is 109 characters.
 */
export function debriefRunKey(userId: string, run: { sessionId: string; text: string }): string {
  return hashedRunKey("debrief", userId, [run.sessionId, run.text.trim()]);
}
