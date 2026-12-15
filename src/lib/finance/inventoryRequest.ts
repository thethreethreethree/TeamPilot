/**
 * The body the inventory page sends to POST /api/finance/inventory.
 *
 * Receive, sell and adjust post to the ledger dated today, so they carry the open period's id and cannot be sent
 * without one. Create only adds the item to the list: it posts nothing, and the route's create body is strict with
 * sku and name alone, so a periodId on it was refused with a 400 (audit 2026-12-15) and no item could ever be added.
 */
export type InventoryAction =
  | { action: "create"; sku: string; name: string }
  | { action: "receive"; itemId: string; qty: number; unitCost: number }
  | { action: "sell"; itemId: string; qty: number }
  | { action: "adjust"; itemId: string; qtyDelta: number; reason: string };

export function inventoryRequestBody(
  body: InventoryAction,
  periodId: string | null,
): { body: Record<string, unknown> } | { needsPeriod: true } {
  if (body.action === "create") return { body: { ...body } };
  if (!periodId) return { needsPeriod: true };
  return { body: { ...body, periodId } };
}
