import { createAdminClient } from "@/lib/supabase/admin";

/**
 * A stored daily ceiling for the public, signed-out demo engines (review 2026-12-14).
 *
 * The per-IP rateLimit lives in each server instance's memory, so many IPs, or many instances, multiply it without
 * bound. This counts the demo's own rows in the AI cost ledger (ai_usage, written per model call with the engine name
 * and company_id null for ELOSTATE's own work) over the last 24 hours, which every instance shares.
 *
 * A failed count does not close the demo: the per-IP limits still apply, and the failure is logged.
 */
export const DEMO_DAILY_REPLIES = 300;

export type DemoEngine = "care_demo_ask" | "sales_demo_roleplay";

export async function demoBudgetExhausted(engine: DemoEngine, now: number = Date.now()): Promise<boolean> {
  try {
    const since = new Date(now - 24 * 60 * 60 * 1000).toISOString();
    const { count, error } = await createAdminClient()
      .from("ai_usage")
      .select("id", { count: "exact", head: true })
      .is("company_id", null)
      .eq("engine", engine)
      .gte("created_at", since);
    if (error) {
      console.error(`[demo-budget] could not count ${engine} usage:`, error.message);
      return false;
    }
    return (count ?? 0) >= DEMO_DAILY_REPLIES;
  } catch (err) {
    console.error(`[demo-budget] count threw for ${engine}:`, err);
    return false;
  }
}
