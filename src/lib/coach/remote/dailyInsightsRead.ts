import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { getScheduleSettings } from "@/lib/schedule/settings";
import { readAdoptionInputs } from "./adoptionRead";
import { trackerListensSince } from "./trackers";
import { BASE_DAYS, topPerformerBehaviors, trackerTrends, unusualCalls, type InsightTracker } from "./dailyInsights";
import { NORM_DAYS } from "./teamNorms";
import type { StatRow } from "./teamStats";
import { unreadFor } from "./smartScans";

/**
 * The reads behind the managers' daily insights (C-CI-91; dailyInsights.ts counts). Computed on read, no cron and no
 * paid call. Bounded: one window of the recent days plus BASE_DAYS (at most 35 days) of the caller's sales calls,
 * every read paged or chunked (adoptionRead's pages of 100 calls), live trackers capped at 200 as the adoption board is.
 *
 * Calls, tracker hits and talk stats are read through the CALLER's client, so the reporting tree applies and a call
 * hidden from them (company phrases, private marks) is not in any count, list or average. Scores pick who the top
 * performers are; they are read with the service role, pinned to the company, only for reps the caller's own read
 * already returned, so a hidden call's score still counts toward its rep's average (scores keep hidden calls) while no
 * hidden call is ever named or averaged. The company's time zone (a setting, no call data) places tracker dates.
 */
const DAY = 86_400_000;
const MISSING = new Set(["PGRST205", "42P01"]);

export async function readDailyInsights(db: SupabaseClient, companyId: string, recentDays: number, nowMs = Date.now()) {
  const since = new Date(nowMs - (recentDays + BASE_DAYS) * DAY).toISOString();
  const normSince = nowMs - NORM_DAYS * DAY;
  type T = { id: string; name: string; created_at: string; live_at?: string | null; starts_on?: string | null; ends_on?: string | null; channels?: string[] | null; stages?: string[] | null; kind?: string | null };
  const tr = await db.from("keyword_trackers_live").select("id, name, created_at, live_at, starts_on, ends_on, channels, stages, kind").order("name").limit(200);
  if (tr.error && !MISSING.has(String(tr.error.code))) return { ok: false as const, what: "trackers" };
  const list = ((tr.error ? [] : tr.data) ?? []) as T[];
  const staged = list.some((t) => t.stages && t.stages.length);
  const inputs = await readAdoptionInputs(db, list.map((t) => t.id), since, staged ? { companyId } : null, { smart: list.some((t) => t.kind === "smart") });
  if (!inputs) return { ok: false as const, what: "calls" };
  const startedOf = new Map(inputs.calls.map((c) => [c.sessionId, c.startedAt]));

  type R = { session_id: string; rep_id: string; transcript_version: number; talk_ratio_time: number | null; longest_rep_monologue_ms: number | null; longest_customer_story_ms: number | null; interactivity: number | null; patience_ms: number | null; rep_questions_per_hour: number | null; rep_wpm: number | null };
  const stats = await fetchAllPagedInResult<R>(
    inputs.calls.map((c) => c.sessionId),
    (chunk, from, to) => db.from("session_interaction_stats").select("session_id, rep_id, transcript_version, talk_ratio_time, longest_rep_monologue_ms, longest_customer_story_ms, interactivity, patience_ms, rep_questions_per_hour, rep_wpm").in("session_id", chunk).order("id").range(from, to),
    { label: "daily insights stats" },
  );
  if (stats.error) return { ok: false as const, what: "stats" };
  const num = (v: unknown) => (v == null ? null : Number(v));
  const rows: Array<StatRow & { startedAt: string }> = (stats.data ?? [])
    .filter((r) => startedOf.has(String(r.session_id)))
    .map((r) => ({
      sessionId: String(r.session_id), repId: String(r.rep_id), version: Number(r.transcript_version), startedAt: startedOf.get(String(r.session_id))!,
      talkRatioTime: num(r.talk_ratio_time), longestRepMonologueMs: num(r.longest_rep_monologue_ms), longestCustomerStoryMs: num(r.longest_customer_story_ms),
      interactivity: num(r.interactivity), patienceMs: num(r.patience_ms), repQuestionsPerHour: num(r.rep_questions_per_hour), repWpm: num(r.rep_wpm),
    }));
  const normRows = rows.filter((r) => Date.parse(r.startedAt) >= normSince);
  const visibleReps = [...new Set(normRows.map((r) => r.repId))];

  const admin = createAdminClient();
  const scores = visibleReps.length
    ? await fetchAllPagedInResult<{ rep_id: string; total: number | string }>(
        visibleReps,
        (chunk, from, to) => admin.from("pitch_scores_by_channel").select("rep_id, total").eq("company_id", companyId).in("channel", ["phone", "video"]).in("rep_id", chunk).gte("recorded_at", new Date(normSince).toISOString()).order("id").range(from, to),
        { label: "daily insights scores" },
      )
    : { data: [], error: null };
  if (scores.error) return { ok: false as const, what: "scores" };
  const { timezone: timeZone, workweekStart: weekStart } = await getScheduleSettings(admin, companyId);

  const trackers: InsightTracker[] = list.map((t) => ({
    id: t.id, name: t.name, listensSince: trackerListensSince(t),
    scope: { starts_on: t.starts_on ?? null, ends_on: t.ends_on ?? null, channels: t.channels ?? null, stages: t.stages ?? null, timeZone, weekStart, unread: t.kind === "smart" ? unreadFor(inputs.smartUnread, t.id) : null },
  }));
  return {
    ok: true as const,
    recentDays,
    baseDays: BASE_DAYS,
    calls: inputs.calls.length,
    trackers: trackerTrends(trackers, inputs.calls, inputs.hitsByTracker, nowMs, recentDays),
    unusual: unusualCalls(rows, nowMs, recentDays),
    top: topPerformerBehaviors(normRows, (scores.data ?? []).map((s) => ({ repId: String(s.rep_id), total: Number(s.total) }))),
    // The live trackers read stop at 200 (as the adoption board's); the screen says so when it stopped there.
    trackersCapped: list.length >= 200,
  };
}
