import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { accountHealth, type AccountBriefBody, type HealthVerdict } from "./accountBrief";

/**
 * Churn risk on customer accounts (0477; Gong gap C-ACCT-07). THE RULE, stated so it can be checked:
 *   · a customer is an account with at least one won deal;
 *   · a customer is at churn risk when its health (accountHealth(): risks of two or more kinds in the newest brief's
 *     cited signals) reads At risk.
 * Nothing new is asked of the AI: the brief already holds the cited signals. The alert fires when a newly written brief
 * moves a customer INTO At risk — not on every refresh of an account that already read At risk.
 */
export const isChurnRisk = (a: { wonDeals: number; verdict: HealthVerdict | null | undefined }): boolean => a.wonDeals > 0 && a.verdict === "at_risk";

/** Alert only on the move into At risk, for a customer. Pure. */
export const shouldAlertChurn = (prev: HealthVerdict | null, next: HealthVerdict | null, isCustomer: boolean): boolean => isCustomer && next === "at_risk" && prev !== "at_risk";

/**
 * After a NEW account brief is stored: if the account is a customer and this brief moved it into At risk, tell the reps
 * on the account's deals (not the person who asked for the brief — they are looking at it), once per brief each.
 * Service role, every read pinned to the company. Never throws: the brief is already saved; a failure is logged and
 * the count says how many were told.
 */
export async function alertChurnRisk(admin: SupabaseClient, a: { companyId: string; accountId: string; actorId: string }): Promise<number> {
  try {
    const { data: briefs, error: bErr } = await admin.from("account_briefs").select("id, brief, created_at").eq("company_id", a.companyId).eq("account_id", a.accountId).order("id", { ascending: false }).limit(2);
    if (bErr) throw new Error(`briefs: ${bErr.message}`);
    const [newest, before] = (briefs ?? []) as Array<{ id: number; brief: AccountBriefBody; created_at: string }>;
    if (!newest) return 0;
    const next = accountHealth(newest.brief)?.verdict ?? null;
    const prev = before ? accountHealth(before.brief)?.verdict ?? null : null;
    if (next !== "at_risk" || prev === "at_risk") return 0;
    // Every deal on the account, paged (review 2026-12-20): 500 by id missed a won deal past them (no alert for a
    // customer) and the reps on the later deals.
    const { data: deals, error: dErr } = await fetchAllPagedResult<{ id: string; rep_id: string; status: string }>(
      (from, to) => admin.from("remote_prospects_current").select("id, rep_id, status").eq("company_id", a.companyId).eq("account_id", a.accountId).order("id").range(from, to),
      { label: "churn deals", maxRows: 50_000 },
    );
    if (dErr) throw new Error(`deals: ${dErr.message}`);
    const ds = (deals ?? []) as Array<{ rep_id: string; status: string }>;
    if (!shouldAlertChurn(prev, next, ds.some((d) => d.status === "won"))) return 0;
    const reps = [...new Set(ds.map((d) => String(d.rep_id)))].filter((r) => r !== a.actorId);
    if (!reps.length) return 0;
    const { data: people, error: pErr } = await fetchAllPagedInResult<{ id: string; status: string | null }>(
      reps,
      (chunk, from, to) => admin.from("profiles").select("id, status").eq("company_id", a.companyId).in("id", chunk).order("id").range(from, to),
      { label: "churn reps" },
    );
    if (pErr) throw new Error(`people: ${pErr.message}`);
    const active = ((people ?? []) as Array<{ id: string; status: string | null }>).filter((p) => p.status !== "removed").map((p) => String(p.id));
    let told = 0;
    for (const userId of active) {
      const { error } = await admin.from("manager_notifications").insert({ company_id: a.companyId, recipient_id: userId, agent_id: userId, type: "account_churn_risk", payload: { account_id: a.accountId, brief_at: newest.created_at } });
      if (!error) told += 1;
      else if (error.code !== "23505") console.error(`[churn-risk] alert failed account=${a.accountId}: ${error.message}`);
    }
    return told;
  } catch (e) {
    console.error(`[churn-risk] check failed account=${a.accountId}: ${e instanceof Error ? e.message : String(e)}`);
    return 0;
  }
}
