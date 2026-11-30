/**
 * A deal's forecast category (revenue Phase 13b, 0412; Gong F22.6). Its rep (or a manager the tree allows) sets where
 * the deal stands in the forecast, with a reason chosen from a fixed list — never free text: a typed reason could quote
 * the customer, and erasure couldn't reach it (the F22.3 rule). Each change is an event on the deal, so the moves (who,
 * when, why) are its field history. The database checks both lists (0412); these are the same.
 */
export const DEAL_CATEGORIES = ["commit", "best_case", "pipeline", "omitted"] as const;
export type DealCategory = (typeof DEAL_CATEGORIES)[number];
export const CATEGORY_WORD: Record<DealCategory, string> = { commit: "Commit", best_case: "Best case", pipeline: "Pipeline", omitted: "Omitted" };

export const CATEGORY_REASONS = ["confirmed_timing", "budget_approved", "decision_maker_engaged", "paperwork_started", "slipped", "lost_momentum", "not_this_quarter", "other"] as const;
export type CategoryReason = (typeof CATEGORY_REASONS)[number];
export const REASON_WORD: Record<CategoryReason, string> = {
  confirmed_timing: "The customer confirmed the timing",
  budget_approved: "Budget approved",
  decision_maker_engaged: "The decision maker is engaged",
  paperwork_started: "Paperwork started",
  slipped: "The date slipped",
  lost_momentum: "Lost momentum",
  not_this_quarter: "Not this quarter",
  other: "Other",
};

/** A category event's value, checked; null when it isn't one. */
export function categoryValue(v: unknown): { category: DealCategory; reason: CategoryReason } | null {
  const o = (v ?? {}) as { category?: unknown; reason?: unknown };
  return (DEAL_CATEGORIES as readonly unknown[]).includes(o.category) && (CATEGORY_REASONS as readonly unknown[]).includes(o.reason)
    ? { category: o.category as DealCategory, reason: o.reason as CategoryReason }
    : null;
}

/** Each deal's latest category from its events (newest last or any order — the latest created_at wins). Pure. */
export function latestCategories(events: Array<{ id?: number; prospect_id: string; value: unknown; created_at: string }>): Map<string, { category: DealCategory; reason: CategoryReason; at: string }> {
  const out = new Map<string, { category: DealCategory; reason: CategoryReason; at: string; id: number }>();
  for (const e of events) {
    const v = categoryValue(e.value);
    if (!v) continue;
    const had = out.get(e.prospect_id);
    const id = typeof e.id === "number" ? e.id : -1;
    // The latest wins; two at the same moment go to the later-written one (the larger id), whatever the input order.
    if (!had || e.created_at > had.at || (e.created_at === had.at && id >= had.id)) out.set(e.prospect_id, { ...v, at: e.created_at, id });
  }
  return new Map([...out].map(([k, { id: _id, ...c }]) => [k, c]));
}
