import { after, NextRequest, NextResponse } from "next/server";
import { fireCallLinkedOnTranscript } from "@/lib/coach/remote/engage/agents";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import {
  getSession,
  getSessionTranscript,
  appendTranscriptSegment,
  setSessionStatus,
} from "@/lib/data/salesCoach";
import { generateSessionArtifacts } from "@/lib/coach/v5/generateSessionArtifacts";
import { NOT_SCORED_BY_DESIGN } from "@/lib/coach/pitchScore/scoreSession";
import { scoreSessionOnce } from "@/lib/coach/pitchScore/scoreSessionOnce";
import { ATTRIBUTION_SOURCES } from "@/lib/coach/v5/speakerAttribution";
import { isRemoteContext } from "@/lib/coach/sessionContext";

// The five post-call engines run concurrently, each bounded by a 40s (shared) in-code
// timeout (withEngineTimeout). That timeout is only effective if the platform
// actually LETS the function run that long — Vercel's default (~10-15s) would kill
// the function BEFORE the 25s timeout fires, dropping in-flight artifacts AND the
// response. maxDuration declares the budget the resilience code already assumes.
// (Reliability completion of the 2026-07-07 AMD-006 L2 audit — the timeout was
// added but the matching duration budget was never declared.)
// Raised 60→300 (2026-08-14): five concurrent engines over a long call's transcript, plus provider latency, can
// push the route past 60s → the function is killed → a 504. 300s (the Pro max, already used by the STT routes)
// gives the resilience code the headroom it assumes.
export const maxDuration = 300;

/**
 * POST /api/coach/sales-session/[id]/finalize
 *
 * The SERVER-SIDE finalize (founder 2026-06-30, M3 structural fix). Admins
 * must reliably receive the complete Dissect for every (substantive)
 * session. The client calls this ONCE on Stop (with keepalive); the SERVER
 * — independent of whether the browser stays open — appends the transcript
 * and then generates + stores the Dissect and the Summary.
 *
 * This removes the tab-close failure of the old client-side fire-and-forget
 * (the LLM generation no longer depends on the browser staying alive). The
 * Dissect + Summary run in PARALLEL to fit the function budget; one failing
 * does not block the other. A thin session honestly produces no Dissect
 * (§3.4 — no fabrication).
 *
 * Residual holes (honest, §5 — NOT fully closed here): the request must
 * still REACH the server (network down at Stop), the agent must have
 * Stopped at all, and a very long transcript can exceed the 64KB keepalive
 * cap on immediate tab-close. A session left with a transcript but no
 * coach.dissect_generated event is DETECTABLE for a future backfill/retry.
 */
const SegmentInput = z.object({
  speaker: z.enum(["agent", "customer", "unknown"]),
  text: z.string().min(1).max(8000),
  seq: z.number().int().nonnegative(),
  spokenAt: z.string().datetime().optional(),
  // RSS Phase 2 follow-up: a live line's measured end (useLiveCoaching + liveTiming.ts); absent = estimated later.
  endedAt: z.string().datetime().optional(),
  source: z.enum(ATTRIBUTION_SOURCES).optional(), // 0236: why the speaker was assigned (single source of the values)
});
const Body = z.object({
  segments: z.array(SegmentInput).max(2000).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "sales-session-finalize",
    windowMs: 60_000,
    max: 30,
  });
  if (limited) return limited;

  const { id } = await context.params;
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const companyId = (await getCurrentCompanyId()) ?? undefined;
  if (!companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }

  // RLS scopes this to the caller's company; getSession returns owner OR manager.
  const session = await getSession(id);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  // OWNER-ONLY (audit 2026-07-09): finalize APPENDS the live transcript (body.segments)
  // then generates the review from it. Only the session's own rep calls this (from the
  // live-coaching hook on Stop — traced: no manager caller). Gating to the owner closes
  // the §A18 transcript-injection vector (a manager appending fabricated segments via
  // this route) with zero workflow cost, matching segments/cue-outcome/why. Cannot
  // affect the rep's own flow — they ARE the owner.
  if (session.agentId !== auth.user.id) {
    return NextResponse.json(
      { error: "Only the session's own rep can finalize it." },
      { status: 403 }
    );
  }

  // 1. Append the live attributed transcript (append-only, §3.1).
  let appended = 0;
  const appendSeg = (seg: NonNullable<typeof body.segments>[number]) =>
    appendTranscriptSegment({
      sessionId: id,
      speaker: seg.speaker,
      text: seg.text,
      seq: seg.seq,
      spokenAt: seg.spokenAt ?? null,
      endedAt: seg.endedAt ?? null,
      source: seg.source ?? null,
    });
  for (const seg of body.segments ?? []) {
    const r = await appendSeg(seg);
    if (r) appended += 1;
  }

  // 1b. Phone/video: Stop is the end of the call (pre-Zoom review 2026-12-01). The call used to stay "active" until its
  //     rep saved the name — a rep who closed the tab at that step left their manager a call "in progress" (no player,
  //     comments or processing chips, missing from the objection tracker) until the 6-hour auto-close. Ended here, once
  //     its transcript is in; the naming PATCH that follows is then a rename. In person the naming step still ends the
  //     session (founder 2026-08-01: finishing a door session requires naming it).
  if (isRemoteContext(session.context) && session.status === "active") {
    const ended = await setSessionStatus({ sessionId: id, status: "ended", actorId: auth.user.id });
    if (!ended) console.error(`[finalize] couldn't end remote call session=${id}; the naming step or auto-close will`);
  }

  // 2. Read the complete transcript (includes the just-appended turns + any
  //    earlier streamed segments).
  let segments = await getSessionTranscript(id);
  // A line that failed to save looks the same as a replayed one (both come back null), and the review below runs once,
  // so a dropped line used to stay a hole under it for good (review 2026-12-15). Any line sent that isn't in the saved
  // transcript is tried once more before the review reads it; a replay is a no-op by the (session, version, seq) rule.
  const savedSeqs = new Set(segments.map((s) => s.seq));
  const missing = (body.segments ?? []).filter((seg) => !savedSeqs.has(seg.seq));
  if (missing.length > 0) {
    for (const seg of missing) if (await appendSeg(seg)) appended += 1;
    segments = await getSessionTranscript(id);
    const still = missing.filter((seg) => !segments.some((s) => s.seq === seg.seq)).length;
    if (still > 0) console.error(`[finalize] ${still} line(s) still not saved session=${id}`);
  }

  // SERVER IDEMPOTENCY (2026-08-14 finding): the five LLM engines below were run UNCONDITIONALLY — the only
  // guard was the client `finalizedRef`, which is per-mount, so a second POST (a 2nd tab, a retry, a future
  // caller) re-charged all five. Skip regeneration when the dissect already landed — the same
  // `coach.dissect_generated` marker the backfill cron keys on (readable via RLS as the owner's own session
  // event). A FAILED first generation leaves NO marker, so a legitimate retry still runs. The transcript append
  // above is independently idempotent (unique (session_id, seq)).
  const { data: priorDissect, error: priorErr } = await supabase
    .from("events")
    .select("id")
    .eq("kind", "coach.dissect_generated")
    .eq("subject", `sales_session:${id}`)
    .limit(1);
  // A failed read is not "not generated yet" (review 2026-12-14): it re-ran all five paid engines. The transcript is
  // already saved above, so the answer is still a saved call; the review is left to the backfill-dissects cron, which
  // produces it for an ended call with a transcript and no review — never twice.
  if (priorErr) {
    console.error(`[finalize] dissect marker read failed session=${id}; review left to the backfill: ${priorErr.message}`);
    return NextResponse.json({ appended, transcriptSegments: segments.length, deferred: true });
  }
  if ((priorDissect?.length ?? 0) > 0) {
    return NextResponse.json({
      appended,
      transcriptSegments: segments.length,
      alreadyGenerated: true,
    });
  }

  // 3. Generate + store the Dissect, Summary, Timeline, Pivot, and Intel
  //    SERVER-SIDE, in parallel. One failing does not block the others (each
  //    .catch); the pivot/timeline are stored alongside the summary so the
  //    Conversation-summary surface shows them the moment the call ends
  //    (workflow continuity, §1.5.1) — not only after a manual re-summarize.
  //
  //    RESILIENCE (audit 2026-07-07, AMD-006 L2): each call is also bounded by a
  //    timeout. This runs under keepalive; without the bound a single HUNG
  //    provider call would hold the whole route (and the response) until the
  //    platform kills the function, dropping every artifact. On timeout that one
  //    engine degrades to its empty fallback (same as a failure — the
  //    "Generate missing" backfill covers it) while the rest still persist. The
  //    happy path is unchanged.
  // Per-engine timeout (40s) lives in the shared withEngineTimeout helper; the five-engine generation itself
  // is the shared generateSessionArtifacts (A16 drift-guard) so the UPLOADED-recording path (/label-transcript)
  // produces the identical artifact set from ONE definition — no copy-paste to drift.
  const { dissect, summary, moments, pivot, intel } = await generateSessionArtifacts({
    // The transcript a press read is the one this run reads, so a press's run stands (review round 45).
    skipIfHeld: true,
    companyId,
    actorId: auth.user.id,
    sessionId: id,
    session,
    segments,
    agentsLater: true,
  });
  // Engage E12: the call-added agents (an AI read when one fills the playbook) after the reply, never in it.
  after(() => fireCallLinkedOnTranscript(null, { companyId, sessionId: id }));

  /**
   * SCORE THE PITCH HERE, because "when the recording is finished" is when it should happen.
   *
   * Until this line, `pitch_scores` had exactly one caller: a button on the session page. So the
   * Recordings tab, the leaderboard, best-pitches, the breakdown, milestones, disputes and every
   * Pattern Interrupt screen showed only the pitches somebody remembered to grade by hand. A
   * partner asked why the manager dashboard was empty, and this was the answer
   * (docs/AUDIT-UNTRIGGERED-ARTIFACTS-2026-09-24.md).
   *
   * WHY THIS ROUTE. It already holds everything scoring needs — the authenticated caller, the
   * company, the session, the transcript — and it is already the place where "this recording is
   * done, derive things from it" happens. Adding a fourth close path to hook would have been a
   * fourth thing to keep in step.
   *
   * IT CANNOT FAIL THE FINALIZE. A rep finishing a call must never see an error because a grader
   * was slow; the transcript and the five artifacts are saved and correct by this point. A failure
   * logs and the recording stays scoreable by the button and by the drain.
   *
   * `skipIfScored` because /finalize is reachable more than once for one session — the client
   * retries it, and a second grading would bill the same pitch twice and write a second row that
   * every per-session read would then have to disambiguate.
   */
  let pitchScored = false;
  try {
    // Under the call's pitch_score claim (review round 50): while a press or another server run is grading this call,
    // this one is skipped (null) rather than paid for twice; that run stores the score.
    const scored = await scoreSessionOnce({ sessionId: id, companyId, db: supabase, skipIfScored: true });
    pitchScored = scored?.ok === true;
    if (scored && !scored.ok && !NOT_SCORED_BY_DESIGN.has(scored.reason)) {
      // A huddle reaching here is ordinary and not worth a log line. Anything else is a pitch that
      // SHOULD have scored and did not, which is the silence this whole build exists to end.
      console.error(`[finalize] session=${id} was not scored: ${scored.reason} — ${scored.humanMessage}`);
    }
  } catch (err) {
    console.error(`[finalize] scoring threw for session=${id}:`, err);
  }

  return NextResponse.json({
    appended,
    transcriptSegments: segments.length,
    pitchScored,
    dissectGenerated: !!dissect?.hasSignal,
    summaryGenerated: !!summary,
    momentsGenerated: Array.isArray(moments) && moments.length > 0,
    pivotGenerated: !!pivot,
    intelGenerated: !!intel,
  });
}
