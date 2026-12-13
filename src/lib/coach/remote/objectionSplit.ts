/**
 * The Objections tab's two cards (founder revision 2026-12-13: "shows what objections they struggle with the most,
 * which ones they answer very well"). THE RULE, stated so it can be checked:
 *   · only an objection raised at least MIN_RAISED times counts — one lucky call is not a strength;
 *   · struggle: handled rate below STRUGGLE_BELOW, weakest first (ties: raised more often first);
 *   · handle well: handled rate at or above WELL_FROM, strongest first (ties: raised more often first);
 *   · at most TOP of each; a type is never in both lists. Pure.
 */
export const MIN_RAISED = 2;
export const STRUGGLE_BELOW = 0.6;
export const WELL_FROM = 0.8;
export const TOP = 3;

export type ObjectionType = { type: string; label: string; raised: number; handled: number; rate: number | null };

export function objectionSplit<T extends ObjectionType>(types: T[]): { struggle: T[]; well: T[] } {
  const counted = types.filter((t) => t.raised >= MIN_RAISED && t.rate !== null);
  const struggle = counted.filter((t) => (t.rate as number) < STRUGGLE_BELOW).sort((a, b) => (a.rate as number) - (b.rate as number) || b.raised - a.raised).slice(0, TOP);
  const well = counted.filter((t) => (t.rate as number) >= WELL_FROM).sort((a, b) => (b.rate as number) - (a.rate as number) || b.raised - a.raised).slice(0, TOP);
  return { struggle, well };
}
