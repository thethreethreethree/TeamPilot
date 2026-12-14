import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { constantTimeEqual } from "@/lib/api/constantTime";
import { stitchSessionAudio } from "@/lib/coach/v5/stitchSessionAudio";
import { recordSessionFailure } from "@/lib/coach/remote/session/failures";

/**
 * GET /api/coach/sales-session/auto-close-stale-cron — end ABANDONED live sessions (2026-08-21 capture-reliability).
 *
 * A coaching session is minutes long, but 166 sessions were stuck status='active' for DAYS/weeks (oldest from
 * July) because ending requires the rep to click Stop → name → submit; a tab-close leaves the session active
 * forever, and nothing server-side ever closed it (capture-health only COUNTS ended sessions, so the stuck-active
 * population was invisible). This closes any session still 'active' older than STALE_HOURS: it stamps
 * status='ended' (the 0070 trigger sets ended_at), so it (a) drops out of the "active" clutter in Session
 * Monitoring and (b) becomes eligible for the backfill-dissects cron if it has a transcript. Only closes clearly-
 * abandoned sessions — a real call never stays active for hours — so it can't cut off live coaching.
 *
 * Auth: the same CRON_SECRET Bearer + constantTimeEqual pattern as the other coach/retention crons. Bounded batch
 * with an honest `bounded` flag (§3.4 — never a silent "all done").
 */

const STALE_HOURS = 6;
// Stitch the incrementally-uploaded audio chunks for the sessions we close (the never-Stopped population, where
// the on-Stop persist never ran) — capped so the extra download+concat+upload work stays inside maxDuration.
// Steady-state closures/run are few (only sessions crossing the 6h line that hour), so the cap rarely binds.
const STITCH_PER_RUN = 25;
// A session whose stitch keeps failing stays active (so the next run tries again) until this many hours after it
// started; then it is closed anyway, logged, with no "No audio" row (a failed stitch is not proof of no audio).
const GIVE_UP_HOURS = 72;

// Raised to 300 (2026-08-21): closing is a single UPDATE, but we now also stitch up to STITCH_PER_RUN sessions'
// audio chunks (download+concat+upload each), which needs more than the old 60s ceiling under a burst.
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET not set — auto-close disabled until configured." },
      { status: 503 },
    );
  }
  const header = req.headers.get("authorization") ?? "";
  if (!constantTimeEqual(header, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - STALE_HOURS * 60 * 60 * 1000).toISOString();

  // Oldest-first so a backlog drains the longest-stuck sessions first. Bounded so a huge backlog can't truncate
  // mid-run past maxDuration — the `bounded` flag makes an incomplete run self-heal on the next tick.
  const { data: stale, error } = await admin
    .from("coaching_sessions")
    .select("id, company_id, started_at")
    .eq("status", "active")
    .lt("started_at", cutoff)
    .order("started_at", { ascending: true })
    .order("id", { ascending: true })
    // Only as many as this run can stitch (cron review 2026-12-14): this is the only stitcher, and a session closed
    // here is never 'active' again — it closed up to 300 and stitched 25, so the rest kept their chunks unassembled,
    // with no recording and no "No audio" row, for good. One extra row tells whether more are waiting.
    .limit(STITCH_PER_RUN + 1);
  if (error) {
    console.error("[coach/auto-close-stale-cron] query failed:", error.message);
    return NextResponse.json({ error: "Auto-close query failed." }, { status: 500 });
  }

  const batch = (stale ?? []).slice(0, STITCH_PER_RUN) as Array<{ id: string; company_id: string | null; started_at: string | null }>;
  const companyById = new Map(batch.map((r) => [r.id, r.company_id]));
  const giveUpBefore = Date.now() - GIVE_UP_HOURS * 60 * 60 * 1000;
  let closed = 0;
  let stitched = 0;
  let held = 0;

  // STITCH FIRST, while the session is still active (review 2026-12-14). This cron is the only stitcher for a call
  // that was never Stopped, and a closed session is never picked again, so closing first turned one passing storage
  // fault into a lost recording. Now a stitch that threw leaves the session active and the next run tries again; only
  // a stitch that ran (or a session past GIVE_UP_HOURS) is closed.
  const ids: string[] = [];
  const tried = new Set<string>();
  for (const row of batch) {
    const companyId = row.company_id;
    if (!companyId) {
      ids.push(row.id);
      continue;
    }
    try {
      const r = await stitchSessionAudio({ companyId, sessionId: row.id });
      tried.add(row.id);
      if (r.stitched) stitched += 1;
      ids.push(row.id);
    } catch (e) {
      const started = row.started_at ? Date.parse(row.started_at) : NaN;
      if (Number.isFinite(started) && started < giveUpBefore) {
        console.error(`[coach/auto-close-stale-cron] stitch still failing after ${GIVE_UP_HOURS}h; closing without a recording session=${row.id}:`, e);
        ids.push(row.id);
      } else {
        console.error(`[coach/auto-close-stale-cron] stitch failed; left active for the next run session=${row.id}:`, e);
        held += 1;
      }
    }
  }
  if (ids.length > 0) {
    // Single UPDATE over the batch (the 0070 active→ended trigger stamps ended_at). Re-scope the WHERE to
    // status='active' so a session ended by another path between the read and write is not double-closed.
    const { data: updated, error: upErr } = await admin
      .from("coaching_sessions")
      .update({ status: "ended" })
      .in("id", ids)
      .eq("status", "active")
      .select("id");
    if (upErr) {
      console.error("[coach/auto-close-stale-cron] update failed:", upErr.message);
      return NextResponse.json({ error: "Auto-close update failed." }, { status: 500 });
    }
    closed = updated?.length ?? 0;

    // "Never lose the recording" (founder 2026-08-21): these sessions were never cleanly Stopped, so the on-Stop
    // persist never ran; their chunks were stitched above, before the close.
    for (const row of updated ?? []) {
      const companyId = companyById.get(row.id as string);
      if (!companyId) continue;
      // RSS Phase 15a follow-up (F5.9): an abandoned phone/video call that still has no recording after the stitch is
      // recorded as "No audio was saved", so it shows on the managers' "Calls not processed" list instead of sitting
      // as "uploading" forever. Only after a stitch that ran (a failed stitch is not proof of no audio); door sessions
      // are skipped inside recordSessionFailure; one row per call and reason.
      if (tried.has(row.id as string)) {
        const { data: s, error: sErr } = await admin.from("coaching_sessions").select("context, audio_asset_url").eq("id", row.id as string).eq("company_id", companyId).maybeSingle();
        if (sErr) console.error(`[coach/auto-close-stale-cron] audio check failed session=${row.id}: ${sErr.message}`);
        else if (s && !s.audio_asset_url) await recordSessionFailure({ sessionId: row.id as string, companyId, context: (s.context as string | null) ?? null, reason: "NO_AUDIO" });
      }
    }
  }

  // `held`: sessions left active because their stitch failed this run (retried next run); never silent.
  return NextResponse.json({ closed, stitched, held, staleHours: STALE_HOURS, bounded: (stale ?? []).length > STITCH_PER_RUN });
}
