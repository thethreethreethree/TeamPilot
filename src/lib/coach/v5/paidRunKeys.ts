import { createHash } from "node:crypto";

/**
 * The run claim's keys for six paid AI runs whose answer is never saved (sweep 2026-12-26): a brief template's preview,
 * the topic-group suggestions, a call's prep, a call's summary scores, a skill's coaching guide and a practice rebuilt
 * from a recorded pitch. A second press, a reload that asks again or a second tab while the first run was still working
 * found nothing stored and paid for the whole run again; each route now holds (ai_run, one of these keys) while it runs
 * (aiRunClaim.withAiRunClaim). once_claims keys are 200 characters at most (migration 0567) and hold ids only, never a
 * customer's or a user's words: anything typed is ONE sha256. The longest, the brief preview's, is 152. Pure.
 */
function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** A brief template tried on one call: the manager, the call and a hash of the sections as sent. */
export function briefPreviewRunKey(userId: string, sessionId: string, sections: unknown): string {
  return `brief-preview:${userId}:${sessionId}:${sha256(sections)}`;
}

/** Topic-group suggestions: the manager (each reads the calls in their own view) and the module. */
export function topicSuggestRunKey(userId: string, module: "remote_sales" | "sales_coach"): string {
  return `topic-suggest:${userId}:${module}`;
}

/** A call's pre-knock prep: the asker and the call (the id read back from the database, never the raw URL). */
export function salesPrepRunKey(userId: string, sessionId: string): string {
  return `prep:${userId}:${sessionId}`;
}

/**
 * A call's summary scores: the call and a hash of the transcript lines it is scored from (their ids), so an edited or
 * replaced transcript is another run. Owner-only, so the call names the asker.
 */
export function summaryScoresRunKey(sessionId: string, segmentIds: string[]): string {
  return `summary-scores:${sessionId}:${sha256(segmentIds)}`;
}

/** A skill's coaching guide: the asker and a hash of the skill's words. */
export function coachingMaterialRunKey(userId: string, focus: string): string {
  return `coaching-material:${userId}:${sha256(focus.trim())}`;
}

/** A practice rebuilt from a recorded pitch: the asker and the pitch. */
export function fromPitchRunKey(userId: string, pitchId: string): string {
  return `from-pitch:${userId}:${pitchId}`;
}

/** A question asked of the coach before a call (sweep 2026-12-26): the asker, the call and a hash of the question. */
export function prepQaRunKey(userId: string, sessionId: string, question: string): string {
  return `prep-qa:${userId}:${sessionId}:${sha256(question.trim())}`;
}

/** A practice scenario written for a skill (sweep 2026-12-26): the asker and a hash of what it is written for. */
export function practiceScenarioRunKey(userId: string, ask: unknown): string {
  return `practice-scenario:${userId}:${sha256(ask)}`;
}
