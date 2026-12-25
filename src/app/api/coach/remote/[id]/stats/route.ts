import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { loadSessionTiming } from "@/lib/coach/remote/interactionStats";
import { conversationLead } from "@/lib/coach/remote/conversationLead";
import { computeInteractionStats, fillerMarkers, questionMarkers, talkTimeLanes } from "@/lib/coach/remote/stats";
import { assetUrlToStoragePath, getAssetObjectInfo, signAssetUrl } from "@/lib/storage/assets";
import { isVideoRecording, plainlyAudio } from "@/lib/coach/remote/recordingKind";
import { createAdminClient } from "@/lib/supabase/admin";
import { activeTrimsBySession } from "@/lib/coach/remote/trimRead";
import { playablePath } from "@/lib/coach/remote/trimmedAudio";

/**
 * GET /api/coach/remote/:id/stats — interaction stats and talk-time lanes for one phone/video session, plus the
 * rep's own 30-day averages (RSS Phase 2; docs/rss/docs/06-UI-SPEC.md stat strip). NEVER a Gong benchmark: norms
 * for these calls must come from ELOSTATE's own sessions (docs/04).
 *
 * Read through the caller's client (getSession and the transcript are RLS-scoped; the 0273 reporting tree
 * applies). Computed from loadSessionTiming — the same read the pipeline stores from — so the strip and the
 * stored row cannot disagree. `estimated` says whether any line's end was estimated (older/live calls).
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const DAY = 86_400_000;

type Avg = { talkRatioTime: number | null; longestRepMonologueMs: number | null; longestCustomerStoryMs: number | null; interactivity: number | null; patienceMs: number | null; repQuestionsPerHour: number | null; repWpm: number | null; sessions: number };

function mean(xs: Array<number | null>): number | null {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-stats", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());

  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });

  const timing = await loadSessionTiming(db, id);
  if (!timing) return NextResponse.json({ remote: false });
  if (timing.segments.length === 0) {
    return NextResponse.json({ remote: true, measurable: false, untimed: timing.untimed });
  }
  const stats = computeInteractionStats(timing.segments);
  const lanes = talkTimeLanes(timing.segments);
  // F9.6 (2026-11-26): the rep's questions as points on the timeline — the same rule as the question rate.
  const questions = questionMarkers(timing.segments);
  // C-CI-26: the customer's questions, by the same rule — what the buyer wanted to know.
  const customerQuestions = questionMarkers(timing.segments, "customer");
  // F9.6 (2026-11-26): the rep's filler words, with when, and a rate per minute of the rep's own talk.
  const fillers = fillerMarkers(timing.segments);
  // C-CI-110: who led — from who asked more questions, who spoke more and who held the longest turn (null: too little).
  const lead = conversationLead(timing.segments);

  // The rep's own last 30 days, latest transcript version per session, this session excluded.
  let averages: Avg | null = null;
  // Every row, paged (review 2026-12-20): an unordered-by-session 500 averaged a busy rep's month from an arbitrary
  // subset. Ordered by session then newest version, so the first row seen per session is its latest (0277: one row per
  // session and version).
  const since30 = new Date(Date.now() - 30 * DAY).toISOString();
  const { data: past, error } = await fetchAllPagedResult<Record<string, unknown>>(
    (from, to) =>
      db
        .from("session_interaction_stats")
        // By when the call happened, as the team norms beside it are (review 2026-12-21): filtering on when the stats
        // were computed let a months-old call back in for 30 days every time its transcript was fixed or trimmed.
        .select("session_id, transcript_version, talk_ratio_time, longest_rep_monologue_ms, longest_customer_story_ms, interactivity, patience_ms, rep_questions_per_hour, rep_wpm, coaching_sessions!inner(started_at)")
        .eq("rep_id", timing.repId)
        .neq("session_id", id)
        .gte("coaching_sessions.started_at", since30)
        .order("session_id")
        .order("transcript_version", { ascending: false })
        .range(from, to),
    { label: "rep stats averages", maxRows: 20_000 },
  );
  if (error && !MISSING.has(String((error as { code?: string }).code))) console.error(`[remote/stats] averages read failed: ${error.message}`);
  if (!error && past) {
    const latest = new Map<string, Record<string, unknown>>();
    for (const r of past as Array<Record<string, unknown>>) if (!latest.has(String(r.session_id))) latest.set(String(r.session_id), r);
    const rows = [...latest.values()];
    if (rows.length > 0) {
      const n = (k: string) => rows.map((r) => (r[k] == null ? null : Number(r[k])));
      averages = {
        talkRatioTime: mean(n("talk_ratio_time")),
        longestRepMonologueMs: mean(n("longest_rep_monologue_ms")),
        longestCustomerStoryMs: mean(n("longest_customer_story_ms")),
        interactivity: mean(n("interactivity")),
        patienceMs: mean(n("patience_ms")),
        repQuestionsPerHour: mean(n("rep_questions_per_hour")),
        // 0502: older rows have no rep_wpm (null) and are skipped, never counted as zero.
        repWpm: mean(n("rep_wpm")),
        sessions: rows.length,
      };
    }
  }

  // The player's audio: the stored pointer is a storage path (upload-recording) or a full URL (session PATCH).
  // Signed only here, after the caller's RLS read proved they may see this session; one hour is a listening session.
  // Review 2026-12-13: a call with active trims is handed only its silenced copy (trimmedAudio.ts) — while that's being
  // made, no link and `audioPreparing` (the page asks for the copy). A failed trims read hands out nothing.
  const path = assetUrlToStoragePath(session.audioAssetUrl);
  let audioUrl: string | null = null;
  let audioPreparing = false;
  let audioUnchecked = false;
  let audioWithheld = false;
  // C-CI-04: the recording handed out is a video file (an uploaded video), so the page plays it as video. A silenced
  // copy is always audio (mp3), so only the recording itself can be video. A failed type read plays it as audio.
  let audioIsVideo = false;
  if (path) {
    try {
      const active = (await activeTrimsBySession(createAdminClient(), session.companyId, [id])).get(id) ?? [];
      const play = await playablePath({ companyId: session.companyId, sessionId: id, sourcePath: path, active });
      if ("path" in play) {
        audioUrl = await signAssetUrl({ storagePath: play.path, expiresInSeconds: 3600 });
        if (audioUrl && play.path === path && !plainlyAudio(path)) {
          const info = await getAssetObjectInfo(path).catch(() => null);
          audioIsVideo = isVideoRecording({ path, contentType: info?.contentType });
        }
      } else audioPreparing = true;
    } catch (e) {
      console.error(`[remote/stats] trims read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
      audioUnchecked = true;
    }
  } else if (session.audioAssetUrl?.startsWith("https://")) {
    // An outside link (the session PATCH route's full URL) is not ours to copy, so it can't be silenced. With cuts
    // active it is not handed out at all, the download route's rule (review 2026-12-21): the player skipping the cuts
    // was no promise, since anyone holding the link heard them. A failed trims read hands out nothing either.
    try {
      const active = (await activeTrimsBySession(createAdminClient(), session.companyId, [id])).get(id) ?? [];
      if (active.length) audioWithheld = true;
      else {
        audioUrl = session.audioAssetUrl;
        // No content type for an outside link: only a name that can't be audio counts as video.
        audioIsVideo = isVideoRecording({ path: session.audioAssetUrl, contentType: null });
      }
    } catch (e) {
      console.error(`[remote/stats] trims read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
      audioUnchecked = true;
    }
  }

  return NextResponse.json({
    remote: true,
    measurable: true,
    estimated: timing.estimated,
    untimed: timing.untimed,
    stats,
    lanes,
    averages,
    // Whose averages these are: the call's rep. A manager reading a rep's call sees them labelled as the rep's.
    ownCall: timing.repId === ctx.userId,
    audioUrl,
    audioPreparing,
    audioUnchecked,
    audioWithheld,
    audioIsVideo,
    questions,
    customerQuestions,
    fillers,
    lead,
  });
}
