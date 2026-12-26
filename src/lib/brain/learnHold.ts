/**
 * The learning cycle's run window (sweep 2026-12-26): POST /api/brain/learn's maxDuration, so the Brain page holds Run
 * learning cycle after a lost or busy answer until a run started by that press has had time to finish. One key per
 * company on the server (brainLearnRunKey), so two teammates or two tabs never pay for two cycles at once.
 */
export const LEARN_MAX_S = 60;
export const LEARN_KEY = "learn";

export function brainLearnRunKey(companyId: string): string {
  return `brain-learn:${companyId}`;
}
