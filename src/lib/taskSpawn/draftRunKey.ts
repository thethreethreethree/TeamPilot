import { stableKey } from "@/lib/http/lostAnswer";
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
  const s = stableKey([req.contextType, req.contextPayload, req.previousTaskDraft ?? null, req.adjustmentPrompt?.trim() || null]);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `draft:${s.length}:${h.toString(36)}`;
}
