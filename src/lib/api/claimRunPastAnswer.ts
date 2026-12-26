import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimOnce, releaseOnce, releaseStaleOnce, type OnceResult } from "@/lib/coach/remote/onceClaims";
import { AI_RUN_BUSY, AI_RUN_CANT_START, aiRunStaleMs } from "@/lib/api/aiRunClaim";

/**
 * withAiRunClaim's claim, for a paid run a press starts that goes on after the answer, in after() (sweep 2026-12-26).
 * withAiRunClaim gives its claim back when the answer is made, so a run in after() would be unclaimed while it pays; here
 * the caller gives it back when that run has settled. The same answers as withAiRunClaim:
 *
 *   taken       → the 409 `building` answer to send: nothing is paid for.
 *   claim threw → the 503 answer to send: refused before paying, rather than risk paying twice.
 *   unavailable → the run goes ahead unclaimed (migration 0594 not applied yet); release does nothing.
 *   won         → { release }: call it once the run in after() has settled, whatever the outcome.
 */
export async function claimRunPastAnswer(args: { key: string; companyId: string; maxDurationSeconds: number; label: string }): Promise<{ release: () => Promise<void> } | NextResponse> {
  const claim = { scope: "ai_run" as const, key: args.key, companyId: args.companyId };
  let claimed: OnceResult;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
    await releaseStaleOnce(admin, claim, aiRunStaleMs(args.maxDurationSeconds));
    claimed = await claimOnce(admin, claim);
  } catch (err) {
    console.error(`[${args.label}] run claim failed for ${args.key}: ${err instanceof Error ? err.message : String(err)}`);
    return NextResponse.json({ error: AI_RUN_CANT_START }, { status: 503 });
  }
  if (claimed === "taken") return NextResponse.json({ error: AI_RUN_BUSY, building: true }, { status: 409 });
  if (claimed === "unavailable") return { release: async () => {} };
  return {
    release: async () => {
      try {
        await releaseOnce(admin, claim);
      } catch (err) {
        console.error(`[${args.label}] releasing the run claim for ${args.key} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
}
