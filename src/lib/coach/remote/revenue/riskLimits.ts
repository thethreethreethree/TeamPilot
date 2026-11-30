import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_RISK_LIMITS, RISK_LIMIT_BOUNDS, type RiskLimits } from "../dealRisk";

/**
 * A company's deal-warning limits (R4, 0407; Gong F20.5): the latest deal_warning_limits row, the defaults
 * (dealRisk.ts) when none. Throws on a failed read — a caller says so rather than warn at the wrong limits.
 */
type Row = { quiet_days: number; ghosted_days: number; min_contacts: number; few_contacts_after_days: number; close_window_days: number };
export async function readRiskLimits(db: SupabaseClient, companyId: string): Promise<{ limits: RiskLimits; custom: boolean }> {
  const { data, error } = await db
    .from("deal_warning_limits")
    .select("quiet_days, ghosted_days, min_contacts, few_contacts_after_days, close_window_days")
    .eq("company_id", companyId)
    .order("id", { ascending: false })
    .limit(1);
  if (error) {
    // Before 0407 is applied there is no table: the defaults, as before.
    if (String((error as { code?: string }).code) === "42P01" || String((error as { code?: string }).code) === "PGRST205") return { limits: DEFAULT_RISK_LIMITS, custom: false };
    throw new Error(`deal warning limits: ${error.message}`);
  }
  const r = (data?.[0] as Row | undefined) ?? null;
  if (!r) return { limits: DEFAULT_RISK_LIMITS, custom: false };
  return {
    custom: true,
    limits: { quietDays: r.quiet_days, ghostedDays: r.ghosted_days, minContacts: r.min_contacts, fewContactsAfterDays: r.few_contacts_after_days, closeWindowDays: r.close_window_days },
  };
}

/** Whether limits are whole numbers inside their bounds (the route checks before writing; the database checks too). */
export function validLimits(l: Partial<Record<keyof RiskLimits, unknown>>): l is RiskLimits {
  return (Object.keys(RISK_LIMIT_BOUNDS) as Array<keyof RiskLimits>).every((k) => {
    const v = l[k];
    const [lo, hi] = RISK_LIMIT_BOUNDS[k];
    return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  });
}
