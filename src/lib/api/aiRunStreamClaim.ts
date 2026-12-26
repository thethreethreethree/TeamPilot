import "server-only";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimOnce, releaseOnce, releaseStaleOnce, type OnceResult } from "@/lib/coach/remote/onceClaims";
import { AI_RUN_BUSY, AI_RUN_CANT_START, aiRunStaleMs } from "@/lib/api/aiRunClaim";

/**
 * withAiRunClaim for a streamed run (sweep 2026-12-26). withAiRunClaim gives its claim back when its callback returns,
 * but a streaming route returns its Response at once and the paid run goes on inside the stream, so wrapped that way
 * the claim would be gone before the first word and a second press would pay again. Here the claim is taken the same
 * way (the stale one cleared first, then claimed) and handed back as a release the route calls in its stream's finally,
 * whether the stream ends, fails or the reader goes away. The answers are withAiRunClaim's:
 *
 *   taken       → a 409 with BUSY: nothing is paid for.
 *   claim threw → a 503 with CANT_START: refused before paying.
 *   unavailable → the run goes ahead unclaimed (migration 0594 not applied yet); its release does nothing.
 *
 * The release runs at most once and never throws: a failed release is logged, and the claim is then cleared as stale
 * after the route's time limit plus a minute.
 */
export type AiRunStreamHold = { release: () => Promise<void> };

export async function claimAiRunStream(args: { key: string; companyId: string; maxDurationSeconds: number; label: string }): Promise<AiRunStreamHold | NextResponse> {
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
  let released = claimed !== "won";
  return {
    release: async () => {
      if (released) return;
      released = true;
      try {
        await releaseOnce(admin, claim);
      } catch (err) {
        console.error(`[${args.label}] releasing the run claim for ${args.key} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
}
