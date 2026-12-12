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

/** 0462: a company entry's id — the same shape the database checks. */
export const LABEL_ID = /^[a-z0-9_-]{1,40}$/;

/** A category event's value, checked; null when it isn't one. `label` (0462) is the company entry picked, when one was. */
export function categoryValue(v: unknown): { category: DealCategory; reason: CategoryReason; label?: string } | null {
  const o = (v ?? {}) as { category?: unknown; reason?: unknown; label?: unknown };
  if (!(DEAL_CATEGORIES as readonly unknown[]).includes(o.category) || !(CATEGORY_REASONS as readonly unknown[]).includes(o.reason)) return null;
  if (o.label !== undefined && o.label !== null && !(typeof o.label === "string" && LABEL_ID.test(o.label))) return null;
  return { category: o.category as DealCategory, reason: o.reason as CategoryReason, ...(typeof o.label === "string" ? { label: o.label } : {}) };
}

/**
 * A company's forecast categories (0462; founder picker 2026-12-12; Gong C-FCST-06). Each entry is named by the company
 * and maps to one of the four base categories, which every forecast sum reads — so a company can split Commit into
 * Commit and Must win without changing what Commit adds up to. With no list set, the four bases are the list.
 */
export type CategoryDef = { id: string; name: string; maps_to: DealCategory };
export const DEFAULT_CATEGORY_LIST: CategoryDef[] = DEAL_CATEGORIES.map((c) => ({ id: c, name: CATEGORY_WORD[c], maps_to: c }));

/**
 * A stored list, checked as the database's rss_valid_category_list does (1–12 entries, ids and names once, an id that
 * is a base name maps to that base); null when it isn't one, so a reader falls back to the default and says so.
 * Mirrors 0462's CHECK term for term (§2.2 re-derivation clause); the database is the authority on writes.
 */
export function parseCategoryList(v: unknown): CategoryDef[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 12) return null;
  const out: CategoryDef[] = [];
  for (const x of v) {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o !== "object" || Object.keys(o).some((k) => !["id", "name", "maps_to"].includes(k))) return null;
    if (typeof o.id !== "string" || !LABEL_ID.test(o.id)) return null;
    if (typeof o.name !== "string" || o.name.trim().length < 1 || o.name.trim().length > 40) return null;
    if (!(DEAL_CATEGORIES as readonly unknown[]).includes(o.maps_to)) return null;
    if ((DEAL_CATEGORIES as readonly string[]).includes(o.id) && o.id !== o.maps_to) return null;
    out.push({ id: o.id, name: o.name.trim(), maps_to: o.maps_to as DealCategory });
  }
  if (new Set(out.map((c) => c.id)).size !== out.length) return null;
  if (new Set(out.map((c) => c.name.toLowerCase())).size !== out.length) return null;
  return out;
}

/**
 * Which entry a deal shows: its picked label when that entry is still on the list (and still maps to the deal's base);
 * otherwise the base's own entry when the list has one; otherwise the base, named as the base. Never guessed. Pure.
 */
export function shownCategory(list: CategoryDef[], c: { category: DealCategory; label?: string | null } | null | undefined): { id: string; name: string; base: DealCategory } | null {
  if (!c) return null;
  const picked = c.label ? list.find((x) => x.id === c.label && x.maps_to === c.category) : undefined;
  const own = picked ?? list.find((x) => x.id === c.category);
  return own ? { id: own.id, name: own.name, base: c.category } : { id: c.category, name: CATEGORY_WORD[c.category], base: c.category };
}

/** Each deal's latest category from its events (newest last or any order — the latest created_at wins). Pure. */
export function latestCategories(events: Array<{ id?: number; prospect_id: string; value: unknown; created_at: string }>): Map<string, { category: DealCategory; reason: CategoryReason; label?: string; at: string }> {
  const out = new Map<string, { category: DealCategory; reason: CategoryReason; label?: string; at: string; id: number }>();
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
