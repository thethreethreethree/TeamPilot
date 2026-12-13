import type { SupabaseClient } from "@supabase/supabase-js";
import { isDealType, latestDealTypes, type DealType } from "./dealType";
import type { Element } from "./playbook";

/**
 * Which playbook a deal reads (0511; gap C-ENAB-50). A company has a default playbook (0373) and may set one per deal
 * type (renewal, upsell, new business). A deal reads its own type's playbook when one is set, else the default —
 * THE rule, decided here once and consumed by the deal list, the deal's playbook panel, the AI reviewer and the deal
 * record (§2.2). Nothing re-derives it.
 */
export type PlaybookRow = { id: number; key: string; name: string; elements: Element[]; dealType: DealType | null };
export type PlaybookSet = { fallback: PlaybookRow | null; byType: Map<DealType, PlaybookRow> };

/** A failed read, carrying the database's code so a caller can tell "the view isn't there yet" from a real failure. */
export class PlaybookReadError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

/** The deal's playbook: its type's, else the company default; null when neither is set. Pure. */
export function playbookFor(set: PlaybookSet, dealType: DealType | null | undefined): PlaybookRow | null {
  return (dealType ? set.byType.get(dealType) : undefined) ?? set.fallback;
}

/** Rows from deal_playbooks_current into a set. A row with an unknown type is ignored, never read as the default. */
export function toPlaybookSet(rows: Array<{ id: number | string; key: string; name: string; elements: unknown; deal_type: string | null }>): PlaybookSet {
  const set: PlaybookSet = { fallback: null, byType: new Map() };
  for (const r of rows) {
    const row: PlaybookRow = { id: Number(r.id), key: r.key, name: r.name, elements: r.elements as Element[], dealType: null };
    if (r.deal_type === null) set.fallback = row;
    else if (isDealType(r.deal_type)) set.byType.set(r.deal_type, { ...row, dealType: r.deal_type });
  }
  return set;
}

/**
 * The company's current playbooks, read through whichever client the caller passes (RLS for a user's client; pinned
 * by companyId for the service role). Throws on a failed read — a failed read is never "no playbook".
 */
export async function loadPlaybookSet(db: SupabaseClient, companyId?: string): Promise<PlaybookSet> {
  let q = db.from("deal_playbooks_current").select("id, key, name, elements, deal_type");
  if (companyId) q = q.eq("company_id", companyId);
  const { data, error } = await q.limit(10);
  if (error) throw new PlaybookReadError(error.message, String(error.code ?? ""));
  return toPlaybookSet((data ?? []) as Array<{ id: number; key: string; name: string; elements: unknown; deal_type: string | null }>);
}

/** The ids of every current playbook in the set — to read the notes of all of them in one query. */
export function playbookIds(set: PlaybookSet): number[] {
  return [...(set.fallback ? [set.fallback.id] : []), ...[...set.byType.values()].map((r) => r.id)];
}

/**
 * One deal's playbook: its current type (the latest 'deal_type' event, latestDealTypes) and the set, through playbookFor.
 * For the single-deal readers (the playbook panel, the AI reviewer, the deal record). Throws on a failed read.
 */
export async function loadDealPlaybook(db: SupabaseClient, dealId: string, companyId?: string): Promise<PlaybookRow | null> {
  let q = db.from("remote_prospect_events").select("id, prospect_id, kind, value, created_at").eq("prospect_id", dealId).eq("kind", "deal_type");
  if (companyId) q = q.eq("company_id", companyId);
  const [set, ev] = await Promise.all([loadPlaybookSet(db, companyId), q.order("id", { ascending: false }).limit(50)]);
  if (ev.error) throw new PlaybookReadError(ev.error.message, String(ev.error.code ?? ""));
  const rows = ((ev.data ?? []) as Array<{ id: number; prospect_id: string; kind: string; value: unknown; created_at: string }>).map((e) => ({ ...e, prospect_id: String(e.prospect_id) }));
  return playbookFor(set, latestDealTypes(rows).get(dealId));
}
