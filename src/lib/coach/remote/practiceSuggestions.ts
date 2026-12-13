import type { Need } from "./repNeeds";

/**
 * Suggested practice (C-ENAB-44, Gong: coaching tasks created from what a rep needs). For each rep, the weakest rubric
 * item they miss at least SUGGEST_MIN_RATE of the time (repNeeds.missRates: at least MIN_GRADED grades, a partial is ½)
 * that a live scenario is tagged to train and that they don't already have — one suggestion per rep. It is a
 * suggestion for the manager to assign (§3.3: guide, don't overtake), never a task made by itself. Pure.
 */
export const SUGGEST_MIN_RATE = 0.5;
export type Suggestion = { repId: string; need: Need; scenarioId: string };

export function suggestPractice(args: {
  needsByRep: Map<string, Need[]>;
  /** Scenario → rubric item tags (training_scenario_elements). */
  tags: Array<{ scenarioId: string; elementId: string }>;
  /** Live (not retired) scenarios, in the order a tie should take. */
  scenarios: Array<{ id: string }>;
  /** What each rep already has, any state. */
  assigned: Array<{ repId: string; scenarioId: string }>;
}): Suggestion[] {
  const byElement = new Map<string, string[]>();
  const live = new Set(args.scenarios.map((s) => s.id));
  const order = new Map(args.scenarios.map((s, i) => [s.id, i]));
  for (const t of args.tags) if (live.has(t.scenarioId)) byElement.set(t.elementId, [...(byElement.get(t.elementId) ?? []), t.scenarioId]);
  for (const ids of byElement.values()) ids.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  const has = new Set(args.assigned.map((a) => `${a.repId}|${a.scenarioId}`));
  const out: Suggestion[] = [];
  for (const [repId, needs] of args.needsByRep) {
    const ranked = needs.filter((n) => n.rate >= SUGGEST_MIN_RATE).sort((a, b) => b.rate - a.rate || b.misses - a.misses || a.elementId.localeCompare(b.elementId));
    for (const need of ranked) {
      const scenarioId = (byElement.get(need.elementId) ?? []).find((id) => !has.has(`${repId}|${id}`));
      if (scenarioId) {
        out.push({ repId, need, scenarioId });
        break;
      }
    }
  }
  return out.sort((a, b) => b.need.rate - a.need.rate || a.repId.localeCompare(b.repId));
}
