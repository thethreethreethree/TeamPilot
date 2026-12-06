/**
 * Learning resources on a scorecard element (RSS Phase 14b, 0416; Gong F15.16). Pure.
 *
 * A manager attaches a title and a link to an element of a scorecard — phone & video, or in person (0453: the two reuse
 * some element ids for different questions, so each resource names its scorecard); a call that missed the element, or
 * only partly hit it, shows them under its score. The rows are append-only (the latest per key decides), so the
 * current list is derived here, and the call page's card is derived from the score the page already shows — the card
 * can't reveal a grade the viewer couldn't see.
 */
import { REMOTE_ELEMENTS } from "@/lib/coach/pitchScore/rubricRemote";
import { ELEMENTS } from "@/lib/coach/pitchScore/rubric";

export const TITLE_MAX = 120;
export const URL_MAX = 500;
/** How many resources one element may carry — a card, not a library. */
export const PER_ELEMENT_MAX = 5;

/** Which scorecard a resource belongs to (0453). */
export type ResourceRubric = "remote" | "in_person";
export const RUBRIC_ELEMENTS: Record<ResourceRubric, ReadonlyArray<{ id: string; section: string; label: string }>> = { remote: REMOTE_ELEMENTS, in_person: ELEMENTS };
export const isResourceRubric = (v: unknown): v is ResourceRubric => v === "remote" || v === "in_person";
/** An element of that scorecard. */
export const isElementOf = (rubric: ResourceRubric, id: unknown): id is string => typeof id === "string" && RUBRIC_ELEMENTS[rubric].some((e) => e.id === id);
export const isRemoteElement = (id: unknown): id is string => isElementOf("remote", id);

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

export type ResourceRow = { id: number; resource_key: string; element_id: string; title: string; url: string; retired: boolean; created_at: string; rubric?: string | null };
export type Resource = { key: string; rubric: ResourceRubric; elementId: string; title: string; url: string; createdAt: string };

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
    .filter((r) => !r.retired && isElementOf(rubricOf(r), r.element_id))
    .map((r) => ({ key: r.resource_key, rubric: rubricOf(r), elementId: r.element_id, title: r.title, url: r.url, createdAt: first.get(r.resource_key) ?? r.created_at }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));
}

/** A row from before 0453 has no scorecard: it is the phone & video one's. */
const rubricOf = (r: ResourceRow): ResourceRubric => (r.rubric === "in_person" ? "in_person" : "remote");

/**
 * The card on a call: each element the call missed or partly hit that has resources ON THE CALL'S SCORECARD, missed
 * first, in rubric order. "Doesn't apply" and hits never show.
 */
export function lowScoreResources(
  elements: Array<{ elementId: string; label: string; grade: string }>,
  resources: Resource[],
  rubric: ResourceRubric = "remote",
): Array<{ elementId: string; label: string; grade: "missed" | "partial"; resources: Resource[] }> {
  const by = new Map<string, Resource[]>();
  for (const r of resources) if (r.rubric === rubric) by.set(r.elementId, [...(by.get(r.elementId) ?? []), r]);
  const order = new Map(RUBRIC_ELEMENTS[rubric].map((e, i) => [e.id, i]));
  return elements
    .filter((e) => (e.grade === "missed" || e.grade === "partial") && by.has(e.elementId))
    .map((e) => ({ elementId: e.elementId, label: e.label, grade: e.grade as "missed" | "partial", resources: by.get(e.elementId)! }))
    .sort((a, b) => Number(a.grade === "partial") - Number(b.grade === "partial") || (order.get(a.elementId) ?? 999) - (order.get(b.elementId) ?? 999));
}
