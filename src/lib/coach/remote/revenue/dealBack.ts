import type { SupabaseClient } from "@supabase/supabase-js";
import { dayInZone } from "@/lib/datetime/dayOf";
import { fetchAllPagedResult, fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { dealRisk, lastContactAt, type RiskLimits } from "../dealRisk";
import type { ProspectRow } from "../prospects";
import { renewalOwners } from "./renewals";

/**
 * "Is back" alerts (0481; Gong gap C-ENG-50). THE RULE, stated so it can be checked:
 *   · a deal is back on `day` when it is OPEN, its newest warning snapshot from before `day` (looking back at most
 *     BACK_LOOKBACK_DAYS) held "gone_quiet" — the nightly job's stored dealRisk verdict, consumed, never re-derived —
 *   · and today dealRisk no longer says gone_quiet,
 *   · and the deal's last contact (a call, or the customer's reply, 0439) falls on or after that snapshot's day.
 * The last term matters: a manager raising the quiet limit also clears "gone quiet", with no one having answered — that
 * is not a customer coming back, and nobody is told.
 * The owners (the rep and anyone holding a split) are told once per deal and contact.
 */
export const BACK_LOOKBACK_DAYS = 7;

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export type PriorSnapshot = { day: string; reasons: string[] };
type BackDeal = Pick<ProspectRow, "id" | "repId" | "status" | "split"> & Parameters<typeof dealRisk>[0];

/** The newest snapshot per deal from rows of any order. Pure. */
export function newestPerDeal(rows: Array<{ prospect_id: string; day: string; reasons: string[] | null }>): Map<string, PriorSnapshot> {
  const out = new Map<string, PriorSnapshot>();
  for (const r of rows) {
    const id = String(r.prospect_id);
    const have = out.get(id);
    if (!have || r.day > have.day) out.set(id, { day: r.day, reasons: r.reasons ?? [] });
  }
  return out;
}

/** The deals back on `day`, each with the contact that brought it back. Pure. */
export function dealsBack<T extends BackDeal>(deals: T[], prior: Map<string, PriorSnapshot>, day: string, limits: RiskLimits, tz?: string | null): Array<{ deal: T; backAt: string }> {
  const out: Array<{ deal: T; backAt: string }> = [];
  for (const d of deals) {
    if (d.status !== "open") continue;
    const snap = prior.get(String(d.id));
    if (!snap || snap.day >= day || !snap.reasons.includes("gone_quiet")) continue;
    if (dealRisk(d, day, limits, tz).reasons.includes("gone_quiet")) continue;
    const at = lastContactAt(d);
    // The contact's day in the company's timezone, the calendar the snapshot days are kept in (its UTC date put a
    // Manila reply at 07:00 on the day before, so the deal never read as back).
    if (!at || Number.isNaN(Date.parse(at)) || dayInZone(at, tz) < snap.day) continue;
    out.push({ deal: d, backAt: at });
  }
  return out;
}

/**
 * Reads the company's snapshots from the lookback window (before today's are written), then tells each active owner of
 * each deal back, once per deal and contact (the 0481 index refuses a repeat: 23505 is "already told"). Service role,
 * pinned to the company. Returns how many were told, or null when a read failed. A single failed insert is logged and
 * the rest still go.
 */
export async function sendBackAlerts(admin: SupabaseClient, companyId: string, deals: BackDeal[], day: string, limits: RiskLimits, tz?: string | null): Promise<number | null> {
  const open = deals.filter((d) => d.status === "open");
  if (!open.length) return 0;
  const { data: rows, error } = await fetchAllPagedResult<{ prospect_id: string; day: string; reasons: string[] | null }>(
    (f, t) => admin.from("deal_warning_snapshots").select("prospect_id, day, reasons").eq("company_id", companyId).gte("day", addDays(day, -BACK_LOOKBACK_DAYS)).lt("day", day).order("id").range(f, t),
    { label: "recent snapshots" },
  );
  if (error) {
    console.error(`[deal-back] snapshots read failed company=${companyId}: ${error.message}`);
    return null;
  }
  const back = dealsBack(open, newestPerDeal(rows ?? []), day, limits, tz);
  if (!back.length) return 0;
  const owners = [...new Set(back.flatMap((b) => renewalOwners(b.deal)))];
  const { data: people, error: pErr } = await fetchAllPagedInResult<{ id: string; status: string | null }>(owners, (k, f, t) => admin.from("profiles").select("id, status").eq("company_id", companyId).in("id", k).order("id").range(f, t), { label: "revenue alert people" });
  if (pErr) {
    console.error(`[deal-back] people read failed company=${companyId}: ${pErr.message}`);
    return null;
  }
  const active = new Set(((people ?? []) as Array<{ id: string; status: string | null }>).filter((p) => p.status !== "removed").map((p) => String(p.id)));
  let told = 0;
  for (const { deal, backAt } of back) {
    for (const userId of renewalOwners(deal)) {
      if (!active.has(userId)) continue;
      const { error: nErr } = await admin.from("manager_notifications").insert({ company_id: companyId, recipient_id: userId, agent_id: userId, type: "deal_back", payload: { deal_id: deal.id, back_at: backAt } });
      if (!nErr) told += 1;
      else if (nErr.code !== "23505") console.error(`[deal-back] alert failed company=${companyId} deal=${deal.id}: ${nErr.message}`);
    }
  }
  return told;
}
