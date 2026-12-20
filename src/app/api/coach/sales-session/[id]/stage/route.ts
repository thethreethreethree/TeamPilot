import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { remoteStage } from "@/lib/coach/remote/session/stage";
import { FAILURE_LABEL, STAGE_CHIPS, type SessionFailureCode } from "@/lib/coach/remote/session/state";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";

/**
 * GET /api/coach/sales-session/:id/stage — where a phone/video session is in processing (RSS Phase 1, F6.6).
 *
 * Everything is read through the CALLER's client: getSession is RLS-scoped (owner, or a manager of the rep under
 * the 0273 reporting tree), and so are the transcript, analysis, score and failure reads. Bearer-reachable.
 *
 * A door session, or a meeting/huddle, answers `{ remote: false }`: the Door Log has its own processing states
 * (D1), and a meeting is not a sales session.
 * Before 0275 the failures table does not exist; that read is treated as "no failure recorded".
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "sales-session-stage", windowMs: 60_000, max: 240 });
  if (limited) return limited;

  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });
  // A remote SALES session only: a video meeting or huddle is not one (isSalesCall, the one verdict).
  if (!isRemoteContext(session.context) || !isSalesCall(session.sessionKind)) return NextResponse.json({ remote: false });

  const [segs, analysis, score, failures] = await Promise.all([
    db.from("coaching_transcript_segments_current").select("id", { count: "exact", head: true }).eq("session_id", id),
    db.from("after_pitch_summaries").select("session_id").eq("session_id", id).limit(1),
    db.from("pitch_scores").select("id").eq("session_id", id).limit(1),
    db.from("session_failures").select("reason_code, created_at").eq("session_id", id).order("created_at", { ascending: false }).limit(1),
  ]);
  const readErr = segs.error ?? analysis.error ?? score.error;
  if (readErr) {
    console.error(`[sales-session/stage] read failed session=${id}: ${readErr.message}`);
    return NextResponse.json({ error: "Couldn't read this session's progress." }, { status: 500 });
  }

  // A no-rubric call: is its coaching stored? The Dissect event, read with the service role pinned to the caller's
  // company (the caller already passed getSession's RLS for this call). A failed read is "not yet", which only
  // changes the chip's words from "Coached" to "open it for coaching"; it never claims coaching that isn't there.
  const noRubric = session.rubricScored === false;
  let coached = false;
  let coachedAt: string | null = null;
  if (noRubric) {
    const { data: ev, error: evErr } = await createAdminClient()
      .from("events")
      .select("id, created_at")
      .eq("company_id", ctx.companyId)
      .eq("kind", "coach.dissect_generated")
      .eq("subject", `sales_session:${id}`)
      .order("created_at", { ascending: false })
      .limit(1);
    if (evErr) console.error(`[sales-session/stage] dissect read failed session=${id}: ${evErr.message}`);
    coached = !evErr && (ev?.length ?? 0) > 0;
    coachedAt = coached ? ((ev?.[0] as { created_at?: string } | undefined)?.created_at ?? null) : null;
  }

  const failure = failures.error ? null : ((failures.data?.[0]?.reason_code as SessionFailureCode | undefined) ?? null);
  const failureAt = failures.error ? null : ((failures.data?.[0] as { created_at?: string } | undefined)?.created_at ?? null);
  const stage = remoteStage({
    status: session.status,
    hasAudio: !!session.audioAssetUrl,
    segmentCount: segs.count ?? 0,
    hasAnalysis: (analysis.data?.length ?? 0) > 0,
    scored: (score.data?.length ?? 0) > 0,
    failure,
    rubricScored: session.rubricScored,
    coached,
    failureAt,
    coachedAt,
  });
  // A no-rubric call never reaches a Scoring stage, so its chips leave that step out.
  const chips = noRubric ? STAGE_CHIPS.filter((c) => c.state !== "scoring") : STAGE_CHIPS;

  return NextResponse.json({
    remote: true,
    state: stage.state,
    failure: stage.failure ? { code: stage.failure, label: FAILURE_LABEL[stage.failure] } : null,
    notRubric: stage.notRubric === true,
    coached: stage.coached === true,
    chips,
  });
}
