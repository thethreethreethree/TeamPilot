import { createHash } from "node:crypto";

/**
 * The run claim's keys for the browser extensions' paid tools (sweep 2026-12-26): C.A.R.E's Ask Coach, Dissect, Spawn
 * task and Summarize, and the Sales Coach's Prospect Intel (which the phone's "Read the prospect" also calls). None of
 * them saves its answer, so a second press while the first was still running found nothing and paid the model again.
 * The routes hold (ai_run, this key) while the model runs (aiRunClaim.withAiRunClaim).
 *
 * Each key is the tool's kind, the presser's id and ONE sha256 of exactly what the tool was sent: once_claims keys are
 * 200 characters at most (0567) and hold ids only, never a customer's words, so the conversation and the draft are only
 * ever hashed. Different text is a different key, so asking about something else is never held. The longest,
 * "care-ext-summarize:" with a uuid and a hash, is 120 characters. Pure.
 */
type ExtensionRunKind = "care-ext-coach" | "care-ext-dissect" | "care-ext-spawn" | "care-ext-summarize" | "sales-ext-dissect";

function extensionRunKey(kind: ExtensionRunKind, userId: string, parts: string[]): string {
  return `${kind}:${userId}:${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`;
}

/** C.A.R.E Ask Coach: the scanned conversation and the agent's draft it grades. */
export function careCoachRunKey(userId: string, run: { conversation: string; draft: string }): string {
  return extensionRunKey("care-ext-coach", userId, [run.conversation, run.draft]);
}

/** C.A.R.E Dissect: the scanned conversation. */
export function careDissectRunKey(userId: string, run: { conversation: string }): string {
  return extensionRunKey("care-ext-dissect", userId, [run.conversation]);
}

/** C.A.R.E Spawn task: the scanned conversation the task draft is written from. */
export function careSpawnRunKey(userId: string, run: { conversation: string }): string {
  return extensionRunKey("care-ext-spawn", userId, [run.conversation]);
}

/** C.A.R.E Summarize: the scanned conversation. */
export function careSummarizeRunKey(userId: string, run: { conversation: string }): string {
  return extensionRunKey("care-ext-summarize", userId, [run.conversation]);
}

/** Sales Coach Prospect Intel (extension and phone): the pasted conversation. `lastSpeaker` is unused by the route. */
export function salesDissectRunKey(userId: string, run: { conversation: string }): string {
  return extensionRunKey("sales-ext-dissect", userId, [run.conversation]);
}
