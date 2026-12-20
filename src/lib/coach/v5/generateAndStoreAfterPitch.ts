import { isSalesCall } from "./salesOnly";
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateAfterPitchSummary, type AfterPitchSummary } from "@/lib/coach/v5/afterPitch";
import { saveAfterPitchSummary, type SalesContext } from "@/lib/data/salesCoach";
import { bankSessionPoints } from "@/lib/coach/gamification/bankPoints";
import { notifySessionNeedsCoaching, notifyStrongSession } from "@/lib/coach/gamification/notify";
import { NEEDS_COACHING_BAND } from "@/lib/coach/gamification/bands";
import type { ExperienceMode } from "@/lib/experience/mode";

/**
 * generateAndStoreAfterPitch — generate the After-Pitch summary, persist it, and emit the coarse
 * company-visible event. Extracted (A16 drift-guard) so BOTH callers run the identical sequence from one
 * definition:
 *   1. The After-Pitch page's POST (on view): the rep/manager opens the page → generates on demand.
 *   2. The session-review backfill (P1, 2026-08-21 capture audit): recovers the After-Pitch for a session
 *      that was never cleanly Stopped/viewed, so it doesn't depend on the rep re-opening the page.
 *
 * The summary is ALWAYS owned by the rep (agent_id), even when a manager triggers it — the row stays
 * rep-private (3 privacy). `actorId` is who triggered generation (a viewing manager, or the agent for a
 * backfill) and only labels the coarse event. A thin/one-sided transcript honestly yields hasSignal:false
 * and stores NOTHING (3.4 — no fabrication). Throws only when the summary itself could not be built (a failed
 * transcript read or engine — not a thin call); the points, notifications and event emit are best-effort.
 */
export async function generateAndStoreAfterPitch(args: {
  companyId: string;
  sessionId: string;
  agentId: string;
  actorId: string;
  context?: SalesContext;
  outcome?: string | null;
  mode?: ExperienceMode;
  /** The session's kind. The after-pitch read and its points are for sales calls only (salesOnly.ts). */
  sessionKind: string;
  /** False: the call was started without the scoring rubric (0565). */
  rubricScored?: boolean;
}): Promise<{ generated: boolean; summary: AfterPitchSummary } | { generated: false; summary: null; notASalesCall: true }> {
  if (!isSalesCall(args.sessionKind)) return { generated: false, summary: null, notASalesCall: true };
  const summary = await generateAfterPitchSummary({
    companyId: args.companyId,
    sessionId: args.sessionId,
    context: args.context,
    outcome: args.outcome,
    mode: args.mode,
    rubric: args.rubricScored,
  });
  if (!summary.hasSignal) return { generated: false, summary };

  await saveAfterPitchSummary({
    sessionId: args.sessionId,
    companyId: args.companyId,
    agentId: args.agentId,
    payload: summary,
  });

  // Gamification (Phase 3): bank this session's points from the just-saved scores. Best-effort + idempotent (the
  // ledger's unique index makes a re-run a no-op) + fast (a DB read+insert, NO LLM), so it runs inline and NEVER
  // throws into the after-pitch flow — a points failure must not break the review a rep is waiting for.
  try {
    const banked = await bankSessionPoints(args.sessionId);
    // A strong session (points at/above the alert line) fans out a manager notification. Best-effort + idempotent.
    if (banked.banked && banked.strong) {
      await notifyStrongSession({
        companyId: args.companyId,
        agentId: args.agentId,
        sessionId: args.sessionId,
        points: banked.points,
        band: banked.band,
      });
    }
    // 0495 (C-ENAB-14): a session in the rubric's lowest band tells the same managers. Best-effort + idempotent.
    if (banked.banked && banked.band === NEEDS_COACHING_BAND) {
      await notifySessionNeedsCoaching({ companyId: args.companyId, agentId: args.agentId, sessionId: args.sessionId, points: banked.points });
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(`[gamification] bank/notify failed for ${args.sessionId}:`, e instanceof Error ? e.message : e);
  }

  // Company-visible event — COARSE COUNTS ONLY, never the private scores.
  try {
    const admin = createAdminClient();
    const { error: storeErr } = await admin.from("events").insert({
      company_id: args.companyId,
      actor: args.actorId,
      kind: "coach.after_pitch_summary_generated",
      subject: `sales_session:${args.sessionId}`,
      payload: {
        moments_count: summary.moments.length,
        has_breakdown: summary.moments.some((m) => m.isBreakdown),
        cue_loop_count: summary.cueLoop.length,
        focus_present: summary.focus !== null,
        coach_version: "after-pitch-v1",
      },
    });
    // Supabase returns a failed write, it does not throw, so the catch never saw it (review 2026-12-14).
    if (storeErr) console.error(`[coach/v5/generateAndStoreAfterPitch] events insert not saved: ${storeErr.message}`);
  } catch {
    /* event emit is best-effort; the summary is already saved */
  }

  return { generated: true, summary };
}
