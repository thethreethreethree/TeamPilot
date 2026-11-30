/**
 * Learning resources on a scorecard element (RSS Phase 14b, 0416; Gong F15.16). Pure.
 *
 * A manager attaches a title and a link to an element of the phone & video rubric; a call that missed the element, or
 * only partly hit it, shows them under its score. The rows are append-only (the latest per key decides), so the
 * current list is derived here, and the call page's card is derived from the score the page already shows — the card
 * can't reveal a grade the viewer couldn't see.
 */
import { REMOTE_ELEMENTS } from "@/lib/coach/pitchScore/rubricRemote";

export const TITLE_MAX = 120;
export const URL_MAX = 500;
/** How many resources one element may carry — a card, not a library. */
export const PER_ELEMENT_MAX = 5;

const ELEMENT_IDS = new Set(REMOTE_ELEMENTS.map((e) => e.id));
export const isRemoteElement = (id: unknown): id is string => typeof id === "string" && ELEMENT_IDS.has(id);

/** A link a resource may carry: https, or a path inside the app (/dashboard/…). Anything else is null. Mirrors 0416's check. */
export function cleanResourceUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || t.length > URL_MAX || /[\s<>"]/.test(t)) return null;
  if (t.startsWith("/dashboard/")) return t.includes("..") || t.includes("//") || t.includes("\\") ? null : t;
  try {
    const u = new URL(t);
    if (u.protocol !== "https:" || !u.hostname) return null;
    const s = u.toString();
    return s.length <= URL_MAX && !/[\s<>"]/.test(s) ? s : null;
  } catch {
    return null;
  }
}

export function cleanTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t && t.length <= TITLE_MAX ? t : null;
}

export type ResourceRow = { id: number; resource_key: string; element_id: string; title: string; url: string; retired: boolean; created_at: string };
export type Resource = { key: string; elementId: string; title: string; url: string; createdAt: string };

/** The resources standing now: the latest row per key, unless it removed the resource; oldest first per element. */
export function currentResources(rows: ResourceRow[]): Resource[] {
  const latest = new Map<string, ResourceRow>();
  const first = new Map<string, string>();
  for (const r of rows) {
    const had = latest.get(r.resource_key);
    if (!had || Number(r.id) > Number(had.id)) latest.set(r.resource_key, r);
    const f = first.get(r.resource_key);
    if (!f || r.created_at < f) first.set(r.resource_key, r.created_at);
  }
  return [...latest.values()]
    .filter((r) => !r.retired && isRemoteElement(r.element_id))
    .map((r) => ({ key: r.resource_key, elementId: r.element_id, title: r.title, url: r.url, createdAt: first.get(r.resource_key) ?? r.created_at }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));
}

/**
 * The card on a call: each element the call missed or partly hit that has resources, missed first, in rubric order.
 * "Doesn't apply" and hits never show.
 */
export function lowScoreResources(
  elements: Array<{ elementId: string; label: string; grade: string }>,
  resources: Resource[],
): Array<{ elementId: string; label: string; grade: "missed" | "partial"; resources: Resource[] }> {
  const by = new Map<string, Resource[]>();
  for (const r of resources) by.set(r.elementId, [...(by.get(r.elementId) ?? []), r]);
  const order = new Map(REMOTE_ELEMENTS.map((e, i) => [e.id, i]));
  return elements
    .filter((e) => (e.grade === "missed" || e.grade === "partial") && by.has(e.elementId))
    .map((e) => ({ elementId: e.elementId, label: e.label, grade: e.grade as "missed" | "partial", resources: by.get(e.elementId)! }))
    .sort((a, b) => Number(a.grade === "partial") - Number(b.grade === "partial") || (order.get(a.elementId) ?? 999) - (order.get(b.elementId) ?? 999));
}
