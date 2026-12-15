import { NextRequest, NextResponse } from "next/server";
import { categoriesOf } from "@/lib/coach/remote/callCategoriesRead";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { createAdminClient } from "@/lib/supabase/admin";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedResult, fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { teamCallStats, weeklyCallStats, type StatRow } from "@/lib/coach/remote/teamStats";
import { topPerformerIds } from "@/lib/coach/remote/teamNorms";
import { getScheduleSettings } from "@/lib/schedule/settings";

/**
 * GET /api/coach/remote/team-stats?days=7|30|90[&bench=<rep ids>] — per rep and team-wide averages of the interaction stats over the
 * period's phone/video calls (2026-11-25; ledger F10.9). Managers only. Read through the manager's OWN client:
 * session_interaction_stats' RLS (0277) lets a manager see reps in their reporting tree only, so the table can't list
 * anyone they couldn't open. Paged (a capped read would undercount silently).
 */
const PERIODS = new Set([7, 30, 90]);
const DAY = 86_400_000;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-team-stats", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  // ?team=<manager> (F10.9 / F16.6): narrow to one manager's team — never wider than the caller's own access.
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const inTeam = (id: string) => !scope.members || scope.members.has(id);
  const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
  if (!PERIODS.has(days)) return NextResponse.json({ error: "Period must be 7, 30 or 90 days." }, { status: 400 });
  const since = new Date(Date.now() - days * DAY).toISOString();
  // ?category= (F10.9, 0367): only calls whose current category is this one.
  const category = new URL(req.url).searchParams.get("category");
  if (category && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(category)) return NextResponse.json({ error: "Unknown category." }, { status: 400 });

  // ?bench= (C-ENAB-39 readiness benchmarking): what the others are measured against. "top" — the top performers by
  // the one rule the call page uses (teamNorms' topPerformerIds); or a list of rep ids the manager picked. Only reps
  // already in the rows (the caller's own reach) can count, so naming someone outside the tree adds nothing.
  const benchRaw = new URL(req.url).searchParams.get("bench") ?? "";
  const benchTop = benchRaw === "top";
  const picked = benchTop ? [] : benchRaw.split(",").filter(Boolean);
  if (picked.length > 50 || picked.some((b) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b))) return NextResponse.json({ error: "Unknown benchmark reps." }, { status: 400 });

  const db = callerScopedDb(req) ?? (await createClient());
  type R = {
    session_id: string; rep_id: string; transcript_version: number; talk_ratio_time: number | null; longest_rep_monologue_ms: number | null;
    longest_customer_story_ms: number | null; interactivity: number | null; patience_ms: number | null; rep_questions_per_hour: number | null; rep_wpm: number | null;
    coaching_sessions: { started_at: string } | Array<{ started_at: string }> | null;
  };
  const { data, error } = await fetchAllPagedResult<R>(
    (from, to) =>
      db
        .from("session_interaction_stats")
        .select("session_id, rep_id, transcript_version, talk_ratio_time, longest_rep_monologue_ms, longest_customer_story_ms, interactivity, patience_ms, rep_questions_per_hour, rep_wpm, coaching_sessions!inner(started_at, context)")
        .eq("company_id", mgr.companyId)
        .gte("coaching_sessions.started_at", since)
        .in("coaching_sessions.context", ["phone", "video"])
        .order("id", { ascending: true })
        .range(from, to),
    { label: "team-stats", maxRows: 50_000 },
  );
  if (error) {
    console.error(`[team-stats] read failed company=${mgr.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load team call stats." }, { status: 500 });
  }
  const num = (v: unknown) => (v == null ? null : Number(v));
  let inCategory: Map<string, string | null> | null = null;
  if (category) {
    inCategory = await categoriesOf(db, (data ?? []).map((r) => String(r.session_id)));
    if (!inCategory) {
      console.error(`[team-stats] category read failed company=${mgr.companyId}`);
      return NextResponse.json({ error: "Couldn't load team call stats." }, { status: 500 });
    }
  }
  const startedAt = (r: R) => {
    const cs = Array.isArray(r.coaching_sessions) ? r.coaching_sessions[0] : r.coaching_sessions;
    return String(cs?.started_at ?? since);
  };
  const rows: Array<StatRow & { startedAt: string }> = (data ?? []).filter((r) => inTeam(String(r.rep_id)) && (!inCategory || inCategory.get(String(r.session_id)) === category)).map((r) => ({
    sessionId: String(r.session_id),
    repId: String(r.rep_id),
    version: Number(r.transcript_version),
    talkRatioTime: num(r.talk_ratio_time),
    longestRepMonologueMs: num(r.longest_rep_monologue_ms),
    longestCustomerStoryMs: num(r.longest_customer_story_ms),
    interactivity: num(r.interactivity),
    patienceMs: num(r.patience_ms),
    repQuestionsPerHour: num(r.rep_questions_per_hour),
    repWpm: num(r.rep_wpm),
    startedAt: startedAt(r),
  }));
  const repIds = [...new Set(rows.map((r) => r.repId))];
  const names = new Map<string, string>();
  if (repIds.length) {
    const { data: profs, error: pErr } = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(repIds, (k, f, t) => db.from("profiles").select("id, full_name").in("id", k).order("id").range(f, t), { label: "team-stats names" });
    if (pErr) {
      console.error(`[team-stats] names read failed company=${mgr.companyId}: ${pErr.message}`);
      return NextResponse.json({ error: "Couldn't load team call stats." }, { status: 500 });
    }
    for (const p of (profs ?? []) as Array<{ id: string; full_name: string | null }>) names.set(String(p.id), p.full_name ?? "Unnamed teammate");
  }
  let bench = new Set(picked);
  if (benchTop) {
    // The period's phone/video call scores, through the caller's client (pitch_scores_by_channel is security_invoker:
    // the manager's tree decides, as for the stats). Every category counts: who is "top" doesn't change with the filter.
    const scores = await fetchAllPagedResult<{ rep_id: string; total: number | string }>(
      (from, to) =>
        db
          .from("pitch_scores_by_channel")
          .select("rep_id, total")
          .eq("company_id", mgr.companyId)
          .in("channel", ["phone", "video"])
          .gte("recorded_at", since)
          .order("id", { ascending: true })
          .range(from, to),
      { label: "team-stats scores", maxRows: 50_000 },
    );
    if (scores.error) {
      console.error(`[team-stats] scores read failed company=${mgr.companyId}: ${scores.error.message}`);
      return NextResponse.json({ error: "Couldn't load team call stats." }, { status: 500 });
    }
    const withCalls = new Set(rows.map((r) => r.repId));
    bench = topPerformerIds(withCalls, (scores.data ?? []).filter((x) => inTeam(String(x.rep_id))).map((x) => ({ repId: String(x.rep_id), total: Number(x.total) }))) ?? new Set();
  }
  const out = teamCallStats(rows, names, bench);
  // C-CI-73: the same averages week by week — the team, and each rep in the table (a 7-day period is one or two weeks).
  const nowIso = new Date().toISOString();
  // Weeks are the company's calendar weeks (companies.timezone; UTC when unset or unreadable — the reader never throws).
  const { timezone, workweekStart } = await getScheduleSettings(createAdminClient(), mgr.companyId);
  const weeks = weeklyCallStats(rows, since, nowIso, undefined, timezone, workweekStart);
  const repWeeks = Object.fromEntries(out.reps.map((x) => [x.repId, weeklyCallStats(rows, since, nowIso, x.repId, timezone, workweekStart)]));
  // Who is in the benchmark (only reps with calls in the period), so the screen can mark them.
  const benchmarkReps = out.reps.filter((x) => bench.has(x.repId)).map((x) => x.repId);
  return NextResponse.json({ days, category: category ?? null, ...out, weeks, repWeeks, benchmarkReps, benchmarkRule: benchTop ? "top" : picked.length ? "picked" : null });
}
