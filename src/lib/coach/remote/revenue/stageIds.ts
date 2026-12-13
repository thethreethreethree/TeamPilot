/**
 * 0446 — a stage's id as the database knows it (rss_stage_key, migration 0446): its `id`, or for a stage saved before
 * 0446 "name:" + its lower-cased, trimmed name. Mirrors that function's coalesce term for term — the editor must send
 * the same key back on a rename, or the renamed stage would be a new one and its deals would fall off it. Pure.
 */
export type StoredStage = { name: string; kind: "open" | "won" | "lost"; stall_days?: number | null; id?: string; requires?: string[]; needs_contract?: boolean };

export function stageId(s: { name: string; id?: unknown }): string {
  return typeof s.id === "string" && s.id ? s.id : `name:${s.name.trim().toLowerCase()}`;
}

/** The list as GET returns it: every stage with its id. Anything that isn't a list reads as "no list" (null). */
export function withStageIds(stages: unknown): Array<StoredStage & { id: string }> | null {
  if (!Array.isArray(stages)) return null;
  return (stages as StoredStage[]).map((s) => ({ ...s, id: stageId(s) }));
}

/**
 * Ids for a list about to be saved (0448 review fix). A stage sent back keeps its id. A new stage takes "name:" + its
 * name when no other stage in the list holds that key: deals whose stage was written before any list existed, or under
 * a name no list held yet, are known by exactly that key (rss_stage_key), so they are in the new stage from the start
 * and follow its later renames. When the key is taken (a stage renamed away from that name keeps it), the new stage
 * gets a fresh id, so the renamed stage's deals don't move to it. Pure apart from makeId.
 */
export function withNewStageIds<T extends { name: string; id?: string }>(stages: T[], makeId: () => string): Array<T & { id: string }> {
  const taken = new Set(stages.map((s) => s.id).filter((x): x is string => !!x));
  return stages.map((s) => {
    if (s.id) return { ...s, id: s.id };
    const byName = stageId({ name: s.name });
    const id = taken.has(byName) ? `s_${makeId()}` : byName;
    taken.add(id);
    return { ...s, id };
  });
}
