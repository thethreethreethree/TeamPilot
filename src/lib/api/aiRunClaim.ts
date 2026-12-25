import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimOnce, releaseOnce, releaseStaleOnce, type OnceResult } from "@/lib/coach/remote/onceClaims";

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
export const AI_RUN_BUSY = "This is still being worked on from an earlier press. Try again in a minute.";
export const AI_RUN_CANT_START = "Couldn't start this right now. Please try again.";

export async function withAiRunClaim(
  args: { key: string; companyId: string; maxDurationSeconds: number; label: string },
  run: (claimed: OnceResult) => Promise<NextResponse>,
): Promise<NextResponse> {
  const claim = { scope: "ai_run" as const, key: args.key, companyId: args.companyId };
  let claimed: OnceResult;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
    await releaseStaleOnce(admin, claim, (args.maxDurationSeconds + 60) * 1000);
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
