/**
 * A deal's type (0476; Gong gap C-DEAL-13 "deal type tags: New Business / Upsell"): what kind of sale it is — new
 * business, an upsell to an existing customer, or a renewal. A fixed list, not free text, so the board can filter on it
 * and the forecast can add it up without two spellings of the same thing. Stored on the deal's own append-only log as
 * { type } (null = cleared); the latest event decides, including a clear.
 */
export const DEAL_TYPES = ["new_business", "upsell", "renewal"] as const;
export type DealType = (typeof DEAL_TYPES)[number];
export const DEAL_TYPE_WORD: Record<DealType, string> = { new_business: "New business", upsell: "Upsell", renewal: "Renewal" };

export const isDealType = (v: unknown): v is DealType => typeof v === "string" && (DEAL_TYPES as readonly string[]).includes(v);

/** The stored value for a set: a type or null (cleared). Anything else is refused (null). */
export function dealTypeEvent(value: unknown): { type: DealType | null } | null {
  if (value === null || value === "") return { type: null };
  return isDealType(value) ? { type: value } : null;
}

/** The type in a stored value; null when cleared or unreadable. */
export function dealTypeOf(value: unknown): DealType | null {
  const t = value && typeof value === "object" ? (value as { type?: unknown }).type : undefined;
  return isDealType(t) ? t : null;
}

/** Each deal's current type from its 'deal_type' events — the latest one decides, a clear included. */
export function latestDealTypes(events: Array<{ id?: number; prospect_id: string; kind: string; value: unknown; created_at: string }>): Map<string, DealType> {
  const latest = new Map<string, { v: DealType | null; at: string; id: number }>();
  for (const e of events) {
    if (e.kind !== "deal_type") continue;
    const id = typeof e.id === "number" ? e.id : -1;
    const had = latest.get(e.prospect_id);
    if (!had || e.created_at > had.at || (e.created_at === had.at && id >= had.id)) latest.set(e.prospect_id, { v: dealTypeOf(e.value), at: e.created_at, id });
  }
  const out = new Map<string, DealType>();
  for (const [k, x] of latest) if (x.v) out.set(k, x.v);
  return out;
}
