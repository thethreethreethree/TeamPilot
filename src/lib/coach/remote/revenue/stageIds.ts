/**
 * 0446 — a stage's id as the database knows it (rss_stage_key, migration 0446): its `id`, or for a stage saved before
 * 0446 "name:" + its lower-cased, trimmed name. Mirrors that function's coalesce term for term — the editor must send
 * the same key back on a rename, or the renamed stage would be a new one and its deals would fall off it. Pure.
 */
export type StoredStage = { name: string; kind: "open" | "won" | "lost"; stall_days?: number | null; id?: string };

export function stageId(s: { name: string; id?: unknown }): string {
  return typeof s.id === "string" && s.id ? s.id : `name:${s.name.trim().toLowerCase()}`;
}

/** The list as GET returns it: every stage with its id. Anything that isn't a list reads as "no list" (null). */
export function withStageIds(stages: unknown): Array<StoredStage & { id: string }> | null {
  if (!Array.isArray(stages)) return null;
  return (stages as StoredStage[]).map((s) => ({ ...s, id: stageId(s) }));
}
