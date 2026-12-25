import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { getSession } from "@/lib/data/salesCoach";
import { resolveCoachingMode } from "@/lib/coach/strategy/resolveCoachingMode";
import { assetUrlToStoragePath, downloadAssetBytes } from "@/lib/storage/assets";
import { stitchSessionAudio } from "@/lib/coach/v5/stitchSessionAudio";
import { transcribeWithDiarization } from "@/lib/care/voice/elevenlabs";
import { generateAndStoreMeetingDissect } from "@/lib/coach/strategy/meeting/generateMeetingDissect";
import { getMeetingPrepBySession, getPrepDocContext } from "@/lib/data/meetingPrep";
import type { MeetingAgenda, StrategyTranscriptSegment } from "@/lib/coach/strategy/coachingStrategy";
import { claimOnce, releaseOnce, releaseStaleOnce } from "@/lib/coach/remote/onceClaims";

/**
 * POST /api/coach/meeting-session/[id]/dissect — the post-meeting review (Phase 6).
 *
 * A meeting doesn't persist a live transcript (the durable AUDIO is the source of truth), so the dissect is
 * produced from a BATCH re-transcription of the audio WITH diarization — which also gives the N-party speaker
 * attribution the live single-mic stream couldn't (the enhancement half of Decision #1, now realized post-hoc).
 * The stored `meeting.dissect_generated` event IS the cache: if one exists we return it WITHOUT re-charging STT
 * or the LLM (the sales retranscribe cost-loop lesson). `?force=1` regenerates. Owner-gated (the facilitator's
 * own meeting); meeting/huddle only.
 */
/** A failed paid attempt (no text stored) and how long the route waits before paying for another. */
const TRANSIENT_KIND = "meeting.dissect_transient";
const TRANSIENT_COOLDOWN_MS = 5 * 60_000;

export const maxDuration = 300; // batch diarization of a multi-minute meeting runs well past the default.

/** How long after Stop the full recording may still be uploading (the panel's "saving now"). */
const SAVE_GRACE_MS = 90_000;

/** A claim older than the route's time limit (plus a margin) was left by a run that died part-way (sweep 2026-12-25). */
const CLAIM_STALE_MS = (maxDuration + 60) * 1000;

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "meeting-session-dissect", windowMs: 60_000, max: 12 });
  if (limited) return limited;

  const { id } = await context.params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const companyId = (await getCurrentCompanyId()) ?? undefined;
  if (!companyId) return NextResponse.json({ error: "No company context." }, { status: 403 });

  const session = await getSession(id);
  if (!session) {
    return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });
  }
  // Owner-only: the dissect re-transcribes (STT cost) + surfaces the meeting's content. Mirrors the cue route.
  if (session.agentId !== auth.user.id) {
    return NextResponse.json({ error: "Only the session's facilitator can review it." }, { status: 403 });
  }
  if (resolveCoachingMode(session.sessionKind) === "sales") {
    return NextResponse.json({ error: "This session is not a meeting or huddle." }, { status: 400 });
  }

  const admin = createAdminClient();
  const subject = `meeting_session:${id}`;
  const force = new URL(req.url).searchParams.get("force") === "1";

  // The stored dissect events are the cache — return without re-charging STT/LLM unless ?force=1. We read the
  // most recent of EITHER kind: a `dissect_generated` returns its payload; a `dissect_attempted` (a prior view
  // that transcribed but found nothing to capture) returns the empty state — WITHOUT re-transcribing again. That
  // consult of the attempted marker is review finding #1: without it, a no-signal meeting re-charged batch STT +
  // LLM on every single view.
  // The stored review, or a recent failed attempt, answers without any paid work. Read before the claim and again
  // after winning it, since a run that finished in between has already stored its review (sweep 2026-12-25).
  const readCached = async (): Promise<NextResponse | null> => {
    const { data: existing, error: cacheErr } = await admin
      .from("events")
      .select("payload, kind, created_at")
      .eq("company_id", companyId)
      .eq("subject", subject)
      .in("kind", ["meeting.dissect_generated", "meeting.dissect_attempted", TRANSIENT_KIND])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    // An unread cache is not "no cache": treating it so re-ran batch STT and the LLM and appended a duplicate review
    // (review 2026-12-14). Retryable, and nothing is charged.
    if (cacheErr) {
      console.error(`[meeting-dissect] cache read failed session=${id}: ${cacheErr.message}`);
      return NextResponse.json({ error: "Couldn't load the review right now — please try again." }, { status: 503 });
    }
    if (existing?.kind === "meeting.dissect_generated" && existing.payload) {
      return NextResponse.json({ dissect: existing.payload, cached: true });
    }
    if (existing?.kind === "meeting.dissect_attempted") {
      return NextResponse.json({ dissect: null, cached: true, empty: true });
    }
    // A review that just failed after paying for speech-to-text is not re-run on every view (review 2026-12-14): each
    // mount or Retry of a long meeting that keeps failing used to pay the full transcription again. Inside the
    // cooldown it answers retryable without any paid work; after it, the next view tries again.
    if (existing?.kind === TRANSIENT_KIND && Date.now() - Date.parse(String(existing.created_at)) < TRANSIENT_COOLDOWN_MS) {
      return NextResponse.json(
        { dissect: null, retryable: true, error: "The last review attempt didn't finish. Try again in a few minutes." },
        { status: 503 }
      );
    }
    return null;
  };
  if (!force) {
    const cached = await readCached();
    if (cached) return cached;
  }

  // Not while it is still being recorded or saved (review 2026-12-21): the review was built from the streamed pieces
  // without the last one, stored for good, and the full recording that landed a moment later never replaced it. Nothing
  // has been paid for yet; the facilitator is told to wait.
  if (!session.audioAssetUrl) {
    if (session.status === "active") {
      return NextResponse.json({ error: "This meeting is still going. End it first, then review it.", retryable: true }, { status: 409 });
    }
    const endedMs = session.endedAt ? Date.parse(session.endedAt) : Number.NaN;
    if (Number.isFinite(endedMs) && Date.now() - endedMs < SAVE_GRACE_MS) {
      return NextResponse.json({ error: "The recording is still saving. Try again in a minute.", retryable: true }, { status: 409 });
    }
  }

  // Prep-up agenda (founder 2026-08-22): if the meeting was prepped, the dissect also measures goal attainment +
  // which must-discuss topics were covered vs missed — against the FULL diarized transcript (§3.5). Read BEFORE any
  // paid work and strictly (review 2026-12-14): the review is cached, so one failed read used to store an
  // agenda-less review for good. A failure is a retryable 503 that has cost nothing yet.
  let agenda: MeetingAgenda | undefined;
  try {
    const prep = await getMeetingPrepBySession(id, { strict: true });
    if (prep) {
      const docContext = await getPrepDocContext(prep.id, undefined, { strict: true });
      agenda = { goal: prep.goal, topics: prep.topics, docContext };
    }
  } catch (e) {
    console.error(`[meeting-dissect] prep read failed session=${id}:`, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load the meeting prep right now — please try again." }, { status: 503 });
  }

  // The paid part: put the recording together, transcribe it and write the review.
  const runReview = async (): Promise<NextResponse> => {
    // Need the durable audio to review a meeting (there is no persisted transcript to fall back on).
    let audioUrl = session.audioAssetUrl;
    // Self-heal (audit INT-1, 2026-08-23): a clean Stop whose full-blob persist failed leaves audio_asset_url NULL
    // with the live chunks still in storage. The stale-close cron only stitches status='active', but /end set
    // 'ended' → nothing would ever assemble those chunks → the review 409-looped forever. Stitch on demand here so
    // the review self-heals from whatever streamed. Idempotent + service-role; no-op ("no chunks") if truly nothing
    // was recorded → the honest 409 below.
    if (!audioUrl) {
      // A stitch that threw is a passing fault, not "this meeting wasn't recorded" (review 2026-12-14): say try again.
      let st: Awaited<ReturnType<typeof stitchSessionAudio>>;
      try {
        st = await stitchSessionAudio({ companyId, sessionId: id });
      } catch (err) {
        console.error(`[meeting-dissect] stitch failed session=${id}:`, err instanceof Error ? err.message : err);
        return NextResponse.json({ error: "Couldn't put the meeting recording together right now — please try again." }, { status: 502 });
      }
      if (st.stitched) {
        const { data: restitched, error: reErr } = await admin
          .from("coaching_sessions")
          .select("audio_asset_url")
          .eq("id", id)
          .eq("company_id", companyId)
          .maybeSingle();
        if (reErr) {
          console.error(`[meeting-dissect] recording read failed session=${id}: ${reErr.message}`);
          return NextResponse.json({ error: "Couldn't read the saved recording right now — please try again." }, { status: 502 });
        }
        audioUrl = (restitched?.audio_asset_url as string | null) ?? null;
      }
    }
    const storagePath = assetUrlToStoragePath(audioUrl);
    if (!audioUrl || !storagePath) {
      return NextResponse.json(
        { error: "No saved recording for this meeting yet — the audio may still be stitching, or the meeting wasn't recorded." },
        { status: 409 }
      );
    }

    const dl = await downloadAssetBytes({ storagePath });
    if (!dl.ok || !dl.bytes) {
      console.error(`[meeting-dissect] download failed session=${id}: ${dl.error ?? "no bytes"}`);
      return NextResponse.json({ error: "Couldn't read the saved recording right now — please try again." }, { status: 502 });
    }

    let segments: StrategyTranscriptSegment[];
    try {
      // Omit numSpeakers → auto-detect N participants (a meeting is N-party, unlike the sales 2-party call).
      const t = await transcribeWithDiarization({ audio: dl.bytes, mimeType: dl.contentType || "audio/webm", meter: { engine: "stt_meeting", companyId, sessionId: id } });
      segments = t.segments.map((s, i) => ({ speaker: s.speakerId, text: s.text, seq: i }));
    } catch (err) {
      console.error(`[meeting-dissect] transcription failed session=${id}:`, err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "Couldn't transcribe the meeting audio right now — please try again." }, { status: 502 });
    }

    const dissect = await generateAndStoreMeetingDissect({
      companyId,
      actorId: auth.user.id,
      sessionId: id,
      sessionTitle: session.clientLabel ?? undefined,
      segments,
      agenda,
    });

    // A TRANSIENT failure (token-starvation / parse-failure / throw / suppressed) wrote NO backoff marker (audit
    // H4), so it isn't cached as a permanent empty. Tell the client the truth — it didn't generate and is
    // retryable — instead of showing the honest-looking empty state that hid a recoverable failure.
    if (dissect.outcome === "transient") {
      // The cooldown marker: no transcript text, only that a paid attempt failed and when (read above).
      const { error: mErr } = await admin.from("events").insert({
        company_id: companyId,
        actor: auth.user.id,
        kind: TRANSIENT_KIND,
        subject,
        payload: { reason: "transient", coach_version: "meeting-dissect-v1" },
      });
      if (mErr) console.error(`[meeting-dissect] cooldown marker write failed session=${id}: ${mErr.message}`);
      return NextResponse.json(
        { dissect: null, retryable: true, error: "The review didn't generate this time — please try again." },
        { status: 503 }
      );
    }

    return NextResponse.json({ dissect, cached: false });
  };

  // One paid run at a time per meeting (sweep 2026-12-25): a second press, a reload or a second tab while the first run
  // is still transcribing used to find no stored review and pay for the whole run again. The claim is given back when
  // this run ends, whatever its outcome; one older than the time limit was left by a run that died and is cleared.
  const claim = { scope: "ai_run" as const, key: `meeting_dissect:${id}`, companyId };
  let claimed: Awaited<ReturnType<typeof claimOnce>>;
  try {
    await releaseStaleOnce(admin, claim, CLAIM_STALE_MS);
    claimed = await claimOnce(admin, claim);
  } catch (err) {
    console.error(`[meeting-dissect] claim failed session=${id}:`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Couldn't start the review right now — please try again." }, { status: 503 });
  }
  if (claimed === "taken") {
    return NextResponse.json(
      { dissect: null, retryable: true, building: true, error: "This review is still being built from an earlier press. Try again in a minute." },
      { status: 503 }
    );
  }
  try {
    if (!force && claimed === "won") {
      const cached = await readCached();
      if (cached) return cached;
    }
    return await runReview();
  } finally {
    if (claimed === "won") await releaseOnce(admin, claim);
  }
}
