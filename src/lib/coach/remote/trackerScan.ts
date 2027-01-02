import { getScheduleSettings } from "@/lib/schedule/settings";
import "server-only";
import { fireTrackerAgents } from "./engage/agents";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { matchTracker, stageAllows, trackerAppliesTo, type KeywordTracker, type Segment } from "./trackers";
import { callLengthMs, stageAtCall } from "./trackerContext";
import { listensBefore } from "./adoption";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";

/**
 * The writer of tracker_hits (migration 0276; RSS Phase 3 step 3, Gong F11.1): match the company's active
 * keyword trackers against a remote sales session's CURRENT transcript and store each hit with its time.
 *
 * Called when a transcript lands (generateSessionArtifacts: live finalize, upload labelling, recovery, backfill)
 * and by the tracker route's "scan recent sessions" after a manager creates a tracker. Idempotent: hits are
 * unique per (tracker, session, transcript version, seq, phrase) and written ON CONFLICT DO NOTHING, so any
 * number of scans of one transcript store one set of hits; a repaired transcript (0269) is a new version and is
 * matched afresh.
 *
 * D1: remote sales sessions only (phone/video, session_kind sales). Door sessions and meetings are skipped.
 * Never throws; returns how many NEW hits it wrote (a re-scan of a stored version is 0, so "N new mentions" is true),
 * or null when it could not run (logged).
 */
export async function scanSessionTrackers(sessionId: string, client?: SupabaseClient): Promise<number | null> {
  try {
    // Resolved INSIDE the try: a missing service key must not throw into the transcript-landing path.
    const admin = client ?? createAdminClient();
    const { data: s, error: sessErr } = await admin
      .from("coaching_sessions")
      .select("id, company_id, agent_id, context, session_kind, started_at, audio_started_at, audio_duration_seconds, ended_at")
      .eq("id", sessionId)
      .maybeSingle();
    // Thrown into the catch below (logged), not read as "not a remote sales call" (review 2026-12-14).
    if (sessErr) throw new Error(`session read failed: ${sessErr.message}`);
    if (!s || !isRemoteContext(s.context) || !isSalesCall((s.session_kind as string | null) ?? "sales")) return 0;
    const companyId = String(s.company_id);

    const { data: trackerRows, error: tErr } = await admin
      // 0352: never a draft. Live trackers, and (0621; cross-exam round 75) one switched off after this call started: it
      // was listening when the call happened, so a repaired transcript (a new version) is matched by it too, or a call
      // that said it would lose the hit and a finished play's result with it.
      .from("keyword_trackers")
      .select("id, name, phrases, side, kind, within_first_seconds, within_last_seconds, window_percent, window_from, stages, starts_on, ends_on, channels, active, deactivated_at")
      .eq("company_id", companyId)
      .eq("draft", false)
      // In the query (review round 76): trackers are never deleted, so the switched-off ones only grow, and read whole they
      // would pass the 1000-row cap and silently drop live trackers. Only the live ones and those off since this call began.
      .or((s.started_at as string | null) ? `active.eq.true,deactivated_at.gt."${String(s.started_at)}"` : "active.eq.true");
    if (tErr) {
      console.error(`[trackerScan] trackers read failed company=${companyId}: ${tErr.message}`);
      return null;
    }
    // Smart trackers (0329) are matched by meaning in smartTrackerScan.ts, never as phrases here.
    // Smart trackers are matched elsewhere; a dated tracker (0344) counts only on calls inside its dates.
    // A tracker's dates are the company's calendar days (2026-12-06) — its time zone read only when a tracker is dated.
    const callStart = (s.started_at as string | null) ?? null;
    const rowsT = ((trackerRows ?? []) as Array<KeywordTracker & { kind?: string; starts_on?: string | null; ends_on?: string | null; active?: boolean; deactivated_at?: string | null }>)
      .filter((t) => t.active !== false || (!!t.deactivated_at && listensBefore(t.deactivated_at, callStart)));
    const timeZone = rowsT.some((t) => t.starts_on || t.ends_on) ? (await getScheduleSettings(admin, companyId)).timezone : "UTC";
    const dated = rowsT.filter(
      (t) => (t.kind ?? "keyword") !== "smart" && trackerAppliesTo({ ...t, timeZone }, (s.started_at as string | null) ?? null, (s.context as string | null) ?? null),
    );
    // 0420 (Phase 16c): a tracker limited to deal stages counts only when the call's deal was at one of them when the
    // call started. Read once, only when some tracker needs it; a failed read skips those trackers (never "any stage").
    let stage: string | null | "failed" = null;
    if (dated.some((t) => t.stages && t.stages.length)) stage = await stageAtCall(admin, companyId, sessionId, (s.started_at as string | null) ?? null);
    const trackers = dated.filter((t) => !(t.stages && t.stages.length) || (stage !== "failed" && stageAllows(t, stage)));
    if (trackers.length === 0) return 0;

    // Paged (Phase 16c): a long call passes PostgREST's 1000 lines, and a capped read silently lost the end of the
    // call — exactly where a "last part" window looks.
    const { data: segRows, error: sErr } = await fetchAllPagedResult<{ speaker: string; text: string; seq: number; spoken_at: string | null; version: number }>(
      (f, t) => admin.from("coaching_transcript_segments_current").select("speaker, text, seq, spoken_at, version").eq("session_id", sessionId).order("seq", { ascending: true }).range(f, t),
      { label: "tracker scan lines" },
    );
    if (sErr) {
      console.error(`[trackerScan] transcript read failed session=${sessionId}: ${sErr.message}`);
      return null;
    }
    const rows = (segRows ?? []) as Array<{ speaker: string; text: string; seq: number; spoken_at: string | null; version: number }>;
    if (rows.length === 0) return 0;

    const base = audioBaseIso((s.started_at as string | null) ?? null, (s.audio_started_at as string | null) ?? null); // 0300
    const start = base ? Date.parse(base) : NaN;
    const segments: Segment[] = rows.map((r) => {
      const at = r.spoken_at ? Date.parse(r.spoken_at) : NaN;
      return {
        speaker: r.speaker === "agent" ? "rep" : r.speaker === "customer" ? "customer" : "unknown",
        // A time only when both clocks exist and the segment is not before the session began.
        startMs: Number.isFinite(at) && Number.isFinite(start) && at >= start ? at - start : null,
        text: r.text,
        seq: r.seq,
      };
    });
    const version = Math.max(1, Number(rows[0]!.version) || 1);
    // 0420: windows from the end, or as a share, are measured on the call's length (the one length rule).
    const callMs = callLengthMs(s as { audio_duration_seconds?: number | null; started_at?: string | null; ended_at?: string | null }, segments.map((g) => g.startMs));

    const hits = trackers.flatMap((t) => {
      try {
        return matchTracker(t, segments, callMs);
      } catch {
        return []; // a tracker that no longer validates matches nothing rather than stopping the others
      }
    });
    if (hits.length === 0) return 0;

    // A plain insert of only the hits not already stored: Postgres refuses ON CONFLICT (even DO NOTHING) on a table
    // with an UPDATE rule (0276:82), and one duplicate in a plain batch insert fails the whole batch.
    const { data: had, error: hadErr } = await admin
      .from("tracker_hits")
      .select("tracker_id, seq, matched")
      .eq("session_id", sessionId)
      .eq("transcript_version", version);
    if (hadErr) {
      console.error(`[trackerScan] hits read failed session=${sessionId}: ${hadErr.message}`);
      return null;
    }
    const key = (t: unknown, seq: unknown, m: unknown) => `${String(t)}|${Number(seq)}|${String(m)}`;
    const stored = new Set(((had ?? []) as Array<{ tracker_id: string; seq: number; matched: string }>).map((r) => key(r.tracker_id, r.seq, r.matched)));
    const fresh = hits.filter((h) => !stored.has(key(h.trackerId, h.seq ?? 0, h.matched)));
    if (fresh.length === 0) return 0;

    const { error } = await admin.from("tracker_hits").insert(
      fresh.map((h) => ({
        tracker_id: h.trackerId,
        session_id: sessionId,
        company_id: companyId,
        rep_id: String(s.agent_id),
        seq: h.seq ?? 0,
        at_ms: h.atMs,
        speaker: h.speaker,
        matched: h.matched,
        transcript_version: version,
      }))
    );
    // 23505: a concurrent scan of the same version stored them first, which is the outcome this call wanted (and they
    // are that scan's new hits, not this one's).
    if (error && error.code === "23505") return 0;
    if (error) {
      console.error(`[trackerScan] hits write failed session=${sessionId}: ${error.message}`);
      return null;
    }
    // Engage E5 (0380): agents watching a tracker heard on this call for the first time.
    // A switched-off tracker starts no agent (its hits only keep the record).
    const on = new Set(trackers.filter((t) => (t as { active?: boolean }).active !== false).map((t) => t.id));
    await fireTrackerAgents(admin, { companyId, sessionId, version, heard: fresh.map((h) => h.trackerId).filter((id) => on.has(id)) });
    return fresh.length;
  } catch (err) {
    console.error(`[trackerScan] threw session=${sessionId}:`, err);
    return null;
  }
}
