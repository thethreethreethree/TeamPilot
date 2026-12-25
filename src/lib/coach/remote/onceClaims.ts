import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A write that must happen once is claimed first (0567 once_claims). The claim is inserted BEFORE the write; the primary
 * key (scope, key) lets one request win, and only the winner writes.
 *
 *   "won"         — this request owns the write: go ahead.
 *   "taken"       — another request already owns it (a second tab, a second click, two people at once): don't write.
 *   "unavailable" — 0567 isn't applied yet: the write goes ahead as it did before the claim existed, and the log says so.
 * Any other failure throws: the caller refuses rather than risk writing twice.
 */
export type OnceScope = "checklist_review" | "callback_task" | "rep_digest" | "api_upload";
export type OnceResult = "won" | "taken" | "unavailable";

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
const DUPLICATE = "23505";

export async function claimOnce(admin: SupabaseClient, args: { scope: OnceScope; key: string; companyId: string }): Promise<OnceResult> {
  const { error } = await admin.from("once_claims").insert({ scope: args.scope, key: args.key, company_id: args.companyId });
  if (!error) return "won";
  const code = String((error as { code?: unknown }).code ?? "");
  if (code === DUPLICATE) return "taken";
  if (MISSING_TABLE.has(code)) {
    console.error(`[onceClaims] once_claims is missing (0567 not applied): ${args.scope} ${args.key} runs unclaimed`);
    return "unavailable";
  }
  throw new Error(`once claim failed: ${error.message}`);
}

/** Gives a claim back when the write made nothing, so the person can try again. A failure is logged: the claim then
 *  stays, and the route's own answer already told the person what happened. */
export async function releaseOnce(admin: SupabaseClient, args: { scope: OnceScope; key: string; companyId: string }): Promise<void> {
  const { error } = await admin.from("once_claims").delete().eq("scope", args.scope).eq("key", args.key).eq("company_id", args.companyId);
  if (error) console.error(`[onceClaims] releasing ${args.scope} ${args.key} failed: ${error.message}`);
}

/** Removes a claim only if it is older than `olderThanMs`: a claim left by a request that died part-way, so its key is
 *  not held for ever. A fresh claim (another request working now) is never touched, whatever the clock says here.
 *  Returns whether one was removed; a failure is logged and counts as none removed. */
export async function releaseStaleOnce(
  admin: SupabaseClient,
  args: { scope: OnceScope; key: string; companyId: string },
  olderThanMs: number,
): Promise<boolean> {
  const cutoff = new Date(Date.now() - olderThanMs).toISOString();
  const { data, error } = await admin
    .from("once_claims")
    .delete()
    .eq("scope", args.scope)
    .eq("key", args.key)
    .eq("company_id", args.companyId)
    .lt("created_at", cutoff)
    .select("key");
  if (error) {
    console.error(`[onceClaims] releasing a stale ${args.scope} ${args.key} failed: ${error.message}`);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}
