import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The company's finance day (YYYY-MM-DD), asked of the database's fin_company_today (0583), which every posting
 * function, aging view and policy check uses. A route must not work out "today" itself (AMD-010: consume the
 * authority's answer): the UTC day differs from the company day for hours every day, so a period or effective date
 * chosen from it disagrees with the ledger (review 2026-12-24).
 *
 * A failed read is logged and gives the UTC day, which is what these routes used before: a default one day off is
 * better than refusing the request, and the posting functions still date and check the entry themselves.
 */
export async function companyFinanceToday(db: SupabaseClient, companyId: string, label: string): Promise<string> {
  const utc = new Date().toISOString().slice(0, 10);
  const { data, error } = await db.rpc("fin_company_today", { p_company: companyId });
  if (error) {
    console.error(`[${label}] company day read failed company=${companyId}: ${error.message}`);
    return utc;
  }
  return typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : utc;
}
