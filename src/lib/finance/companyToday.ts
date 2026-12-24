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
  return (await readCompanyFinanceDay(db, companyId, label)) ?? new Date().toISOString().slice(0, 10);
}

/**
 * The same read with no fallback: null when the database did not answer with a day. For a caller that has a better
 * fallback than the UTC day — a finance page keeps the browser day, which is right for a user in the company's zone
 * (cross-examination 2026-12-24).
 */
export async function readCompanyFinanceDay(db: SupabaseClient, companyId: string, label: string): Promise<string | null> {
  const { data, error } = await db.rpc("fin_company_today", { p_company: companyId });
  if (error) {
    console.error(`[${label}] company day read failed company=${companyId}: ${error.message}`);
    return null;
  }
  if (typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data)) return data;
  console.error(`[${label}] company day read gave no day company=${companyId}`);
  return null;
}
