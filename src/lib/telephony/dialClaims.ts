import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Each paid step of a Dial-from-EloState call runs once (0554 dial_step_claims). The claim is inserted BEFORE the
 * step; the primary key (call, step) lets one request win, and only the winner rings or connects.
 *
 *   "won"         — this request owns the step: go ahead.
 *   "taken"       — the step already ran (a resent ticket, a repeated webhook): do nothing.
 *   "unavailable" — 0554 isn't applied yet: the step goes ahead as it did before the claim existed, and the log says
 *                   so, so a missing migration never stops calls (it only leaves them un-deduplicated).
 * Any other failure throws: the caller refuses the step rather than risk a second paid leg.
 */
export type DialStep = "ring" | "connect";
export type ClaimResult = "won" | "taken" | "unavailable";

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
const DUPLICATE = "23505";

export async function claimDialStep(admin: SupabaseClient, args: { sessionId: string; companyId: string; step: DialStep }): Promise<ClaimResult> {
  const { error } = await admin.from("dial_step_claims").insert({ session_id: args.sessionId, company_id: args.companyId, step: args.step });
  if (!error) return "won";
  const code = String((error as { code?: unknown }).code ?? "");
  if (code === DUPLICATE) return "taken";
  if (MISSING_TABLE.has(code)) {
    console.error(`[telnyx] dial_step_claims is missing (0554 not applied): ${args.step} of call ${args.sessionId} runs unclaimed`);
    return "unavailable";
  }
  throw new Error(`dial claim failed: ${error.message}`);
}
