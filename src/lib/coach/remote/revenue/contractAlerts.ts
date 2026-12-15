import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProspectRow } from "../prospects";
import { contractMissingAt } from "./dealContract";
import { renewalOwners } from "./renewals";
import { withStageIds } from "./stageIds";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";

/**
 * The missing-contract alert (0485; Gong gap C-DEAL-26). Which deals: contractMissingAt — the one rule, consumed (the
 * deal panel shows the same verdict). Who: the deal's owners (the rep and anyone holding a split). Once per person,
 * deal and stage (the 0485 index refuses a repeat: 23505 is "already told"). Service role, pinned to the company.
 * Returns how many were told, or null when a read failed. A single failed insert is logged and the rest still go.
 */
type ContractDeal = Pick<ProspectRow, "id" | "repId" | "status" | "stageLabel" | "split" | "contract">;

export function contractAlertsDue<T extends ContractDeal>(deals: T[], stages: Array<{ name: string; id?: string; needs_contract?: boolean }> | null): Array<{ deal: T; stageId: string }> {
  const out: Array<{ deal: T; stageId: string }> = [];
  for (const d of deals) {
    const at = contractMissingAt(d, stages);
    if (at) out.push({ deal: d, stageId: at });
  }
  return out;
}

export async function sendContractAlerts(admin: SupabaseClient, companyId: string, deals: ContractDeal[]): Promise<number | null> {
  if (!deals.some((d) => d.status === "open" && !d.contract)) return 0;
  const { data: list, error } = await admin.from("deal_stage_lists").select("stages").eq("company_id", companyId).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    console.error(`[contract-alerts] stage list read failed company=${companyId}: ${error.message}`);
    return null;
  }
  const due = contractAlertsDue(deals, withStageIds(list?.stages));
  if (!due.length) return 0;
  const owners = [...new Set(due.flatMap((x) => renewalOwners(x.deal)))];
  const { data: people, error: pErr } = await fetchAllPagedInResult<{ id: string; status: string | null }>(owners, (k, f, t) => admin.from("profiles").select("id, status").eq("company_id", companyId).in("id", k).order("id").range(f, t), { label: "revenue alert people" });
  if (pErr) {
    console.error(`[contract-alerts] people read failed company=${companyId}: ${pErr.message}`);
    return null;
  }
  const active = new Set(((people ?? []) as Array<{ id: string; status: string | null }>).filter((p) => p.status !== "removed").map((p) => String(p.id)));
  let told = 0;
  for (const { deal, stageId } of due) {
    for (const userId of renewalOwners(deal)) {
      if (!active.has(userId)) continue;
      const { error: nErr } = await admin.from("manager_notifications").insert({ company_id: companyId, recipient_id: userId, agent_id: userId, type: "contract_missing", payload: { deal_id: deal.id, stage_id: stageId } });
      if (!nErr) told += 1;
      else if (nErr.code !== "23505") console.error(`[contract-alerts] alert failed company=${companyId} deal=${deal.id}: ${nErr.message}`);
    }
  }
  return told;
}
