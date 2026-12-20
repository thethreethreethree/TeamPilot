import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The company's time zone, for labeling a call by its day (review 2026-12-20). Never throws: a failed or missing read
 * is logged and gives null, which every day helper reads as UTC — a label one day off is better than a failed read.
 * Kept free of heavy imports so low-level loaders can use it (daily.ts companyTimeZone pulls in the agents graph).
 */
export async function readCompanyZone(db: SupabaseClient, companyId: string | null | undefined, label: string): Promise<string | null> {
  if (!companyId) return null;
  try {
    const { data, error } = await db.from("companies").select("timezone").eq("id", companyId).maybeSingle();
    if (error) {
      console.error(`[${label}] company timezone read failed company=${companyId}: ${error.message}`);
      return null;
    }
    const tz = (data as { timezone?: string | null } | null)?.timezone;
    return typeof tz === "string" && tz ? tz : null;
  } catch (e) {
    console.error(`[${label}] company timezone read failed company=${companyId}:`, e);
    return null;
  }
}
