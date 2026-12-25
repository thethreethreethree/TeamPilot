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
export type OnceScope = "checklist_review" | "callback_task" | "rep_digest" | "api_upload" | "hide_phrase" | "ai_run" | "call_grant";
export type OnceResult = "won" | "taken" | "unavailable";

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
const DUPLICATE = "23505";
// The scope's migration is not applied yet (0593 adds hide_phrase, 0594 ai_run and call_grant to the scope check): runs unclaimed, as before the claim
// existed, rather than refusing every write (sweep 2026-12-25).
const SCOPE_NOT_ALLOWED = "23514";

type OnceArgs = { scope: OnceScope; key: string; companyId: string };

/**
 * The time each won claim was stamped with, by the args object it was won with (cross-exam round 43, D4). releaseOnce
 * deletes a claim only with that stamp, so it gives back this request's own claim and never another's: before, press A's
 * finally deleted press B's claim after B had cleared A's as stale, and a third press then ran beside B. Callers pass the
 * same args object to claimOnce and releaseOnce, as every caller does; one that passes a copy releases by key alone.
 */
const stamps = new WeakMap<OnceArgs, string>();
let lastStampMs = 0;
/** A stamp no earlier claim from this instance has: the clock in ms, moved on by one when two claims share a ms. */
function nextStamp(): string {
  lastStampMs = Math.max(Date.now(), lastStampMs + 1);
  return new Date(lastStampMs).toISOString();
}

export async function claimOnce(admin: SupabaseClient, args: OnceArgs): Promise<OnceResult> {
  const stamp = nextStamp();
  const { error } = await admin.from("once_claims").insert({ scope: args.scope, key: args.key, company_id: args.companyId, created_at: stamp });
  if (!error) {
    stamps.set(args, stamp);
    return "won";
  }
  stamps.delete(args);
  const code = String((error as { code?: unknown }).code ?? "");
  if (code === DUPLICATE) return "taken";
  if (MISSING_TABLE.has(code)) {
    console.error(`[onceClaims] once_claims is missing (0567 not applied): ${args.scope} ${args.key} runs unclaimed`);
    return "unavailable";
  }
  if (code === SCOPE_NOT_ALLOWED && /once_claims_scope_check/.test(error.message ?? "")) {
    console.error(`[onceClaims] scope ${args.scope} is not allowed yet (its migration is not applied): ${args.key} runs unclaimed`);
    return "unavailable";
  }
  throw new Error(`once claim failed: ${error.message}`);
}

/** Gives a claim back when the write made nothing, so the person can try again. A failure is logged: the claim then
 *  stays, and the route's own answer already told the person what happened. */
export async function releaseOnce(admin: SupabaseClient, args: OnceArgs): Promise<void> {
  const stamp = stamps.get(args);
  stamps.delete(args);
  let q = admin.from("once_claims").delete().eq("scope", args.scope).eq("key", args.key).eq("company_id", args.companyId);
  if (stamp) q = q.eq("created_at", stamp);
  const { error } = await q;
  if (error) console.error(`[onceClaims] releasing ${args.scope} ${args.key} failed: ${error.message}`);
}

/** Removes a claim only if it is older than `olderThanMs`: a claim left by a request that died part-way, so its key is
 *  not held for ever. A fresh claim (another request working now) is never touched, whatever the clock says here.
 *  Returns whether one was removed; a failure is logged and counts as none removed. */
export async function releaseStaleOnce(
  admin: SupabaseClient,
  args: OnceArgs,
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
