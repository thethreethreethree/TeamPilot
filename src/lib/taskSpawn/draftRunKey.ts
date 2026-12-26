import { inputRunKey } from "@/lib/http/inputRunKey";
import type { SpawnContextPayload, SpawnContextType, SpawnedTaskDraft } from "@/lib/taskSpawn/types";

/** One task-draft request: what it is drawn from, and for a Refine the draft being refined and the change asked for. */
export type DraftRequest = {
  contextType: SpawnContextType;
  contextPayload: SpawnContextPayload;
  previousTaskDraft?: SpawnedTaskDraft;
  adjustmentPrompt?: string;
};

/**
 * The task panel's hold key for one draft request (review round 47): the same inputs as the server's claim key
 * (workRunKeys' taskSpawnRunKey), as a short hash. The panel used one fixed key, so a lost draft from one opening held
 * the next opening's draft of different messages. Pure.
 */
export function draftRunKey(req: DraftRequest): string {
  return inputRunKey("draft", [req.contextType, req.contextPayload, req.previousTaskDraft ?? null, req.adjustmentPrompt?.trim() || null]);
}
