import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimOnce, releaseOnce, releaseStaleOnce, type OnceResult } from "@/lib/coach/remote/onceClaims";
import { claimStaleMs } from "@/lib/http/lostAnswer";

/**
 * One paid AI run per call at a time (sweep 2026-12-25). A second press, a reload that asks again or a second tab while
 * the first run is still working found nothing stored yet and paid for the whole run again. The run is claimed in
 * once_claims (scope ai_run) before any paid work and given back when it ends, whatever the outcome. A claim older than
 * the route's time limit plus a minute was left by a run that died, and is cleared first. The service-role client is made
 * here and used only for the claim, so a route that wraps its run never holds one for reading calls.
 *
 *   taken       → 409 with BUSY: nothing is paid for.
 *   claim threw → 503 with CANT_START: refused before paying, rather than risk paying twice.
 *   unavailable → the run goes ahead unclaimed, as before (migration 0594 not applied yet).
 */
// True whichever press it was: this tab's, another tab's, or a run the server started after the call ended (review round 43:
// "from an earlier press" was false after a reload, and "Try again" invited a second paid press).
export const AI_RUN_BUSY = "This is still being worked on. Check again in a minute.";
export const AI_RUN_CANT_START = "Couldn't start this right now. Please try again.";

/** A run claim older than this was left by a run that died: the route's time limit, plus a minute. */
// The same window the screens wait out after a 504 (lostAnswer's claimStaleMs, review round 47).
export function aiRunStaleMs(maxDurationSeconds: number): number {
  return claimStaleMs(maxDurationSeconds);
}

export async function withAiRunClaim(
  // holderMaxSeconds (review round 45): a key that a longer run also holds, such as the post-call generation the server
  // starts, is cleared as stale by that run's window, not this route's, or a press would clear a live claim and pay twice.
  args: { key: string; companyId: string; maxDurationSeconds: number; label: string; holderMaxSeconds?: number },
  run: (claimed: OnceResult) => Promise<NextResponse>,
): Promise<NextResponse> {
  const claim = { scope: "ai_run" as const, key: args.key, companyId: args.companyId };
  let claimed: OnceResult;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
    await releaseStaleOnce(admin, claim, aiRunStaleMs(Math.max(args.maxDurationSeconds, args.holderMaxSeconds ?? 0)));
    claimed = await claimOnce(admin, claim);
  } catch (err) {
    console.error(`[${args.label}] run claim failed for ${args.key}: ${err instanceof Error ? err.message : String(err)}`);
    return NextResponse.json({ error: AI_RUN_CANT_START }, { status: 503 });
  }
  if (claimed === "taken") return NextResponse.json({ error: AI_RUN_BUSY, building: true }, { status: 409 });
  try {
    return await run(claimed);
  } finally {
    if (claimed === "won") await releaseOnce(admin, claim);
  }
}

/**
 * The same claim, for a run the server starts itself (review round 43): the post-call generation that finalize, the
 * transcript routes and the backfill run. It used to take no claim, so a press during finalize paid for the same dissect
 * or summary twice. Resolves to the release to call when the run has settled (a no-op when the claim is unavailable),
 * or null when another run holds the key: the caller skips that run rather than fail, because the run already going
 * stores its own result. A claim that cannot be made runs without one. `staleMs` is the window of the route that presses this key, so
 * the two clear a dead claim alike.
 */
export async function claimServerRun(args: { key: string; companyId: string; staleMs: number; label: string }): Promise<(() => Promise<void>) | null> {
  const claim = { scope: "ai_run" as const, key: args.key, companyId: args.companyId };
  let claimed: OnceResult;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
    await releaseStaleOnce(admin, claim, args.staleMs);
    claimed = await claimOnce(admin, claim);
  } catch (err) {
    // Nobody pressed anything here, so a claim that cannot be made runs without one, as "unavailable" does: skipping
    // would leave the call with no review at all (review round 43).
    console.error(`[${args.label}] run claim failed for ${args.key}, running without one: ${err instanceof Error ? err.message : String(err)}`);
    return async () => {};
  }
  if (claimed === "taken") return null;
  if (claimed === "unavailable") return async () => {};
  return async () => {
    try {
      await releaseOnce(admin, claim);
    } catch (err) {
      console.error(`[${args.label}] releasing the run claim for ${args.key} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
}
