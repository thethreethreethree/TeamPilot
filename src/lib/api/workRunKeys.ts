import { createHash } from "node:crypto";

/**
 * The run claim's keys for two paid runs outside the coach that save nothing (sweep 2026-12-26): a task draft
 * (/api/tasks/spawn) and a schedule import's column reading (/api/schedule/upload/propose). A second press while the
 * first was still running found nothing stored and paid again. Each key is the run's kind, the asker's id and ONE
 * sha256 of what makes the run distinct: once_claims keys are 200 characters at most and hold ids only, never a
 * customer's words. The longer kind, "schedule-propose:" with a uuid and a hash, is 118 characters. Pure.
 */
type WorkRunKind = "task-spawn" | "schedule-propose";
function workRunKey(kind: WorkRunKind, userId: string, parts: unknown[]): string {
  return `${kind}:${userId}:${createHash("sha256").update(JSON.stringify(parts)).digest("hex")}`;
}

/** A task draft: what it is drawn from, the draft being refined and the change asked for. */
export function taskSpawnRunKey(
  userId: string,
  run: { contextType: string; contextPayload: unknown; previousTaskDraft?: unknown; adjustmentPrompt?: string },
): string {
  return workRunKey("task-spawn", userId, [run.contextType, run.contextPayload, run.previousTaskDraft ?? null, run.adjustmentPrompt?.trim() || null]);
}

/** A schedule import's column reading: the file's text, the header row chosen and the hint given with it. */
export function scheduleProposeRunKey(userId: string, run: { csv: string; headerRowIndex?: number; contextHint?: string }): string {
  return workRunKey("schedule-propose", userId, [run.csv, run.headerRowIndex ?? null, run.contextHint?.trim() || null]);
}
