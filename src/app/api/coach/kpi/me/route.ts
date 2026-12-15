import { NextResponse } from "next/server";
import { companyTimeZone } from "@/lib/coach/remote/revenue/daily";
import { inPeriod, parsePeriod } from "@/lib/coach/kpi/period";
import { createClient } from "@/lib/supabase/server";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import {
  conversionRate,
  closeRate,
  revenue,
  avgDealSize,
  quotaAttainment,
  winLossRatio,
  layer3InputFromPayload,
  dealsWonInMonth,
  sessionsPerDay,
  avgSessionDurationMin,
  layer3Dimension,
  layer3Delta,
  overallSkillProgression,
  qualityConsistency,
  cueAcceptanceRate,
  cueToOutcomeCorrelation,
  relianceReductionFromFirstCue,
  objectionInputFromPayload,
  objectionsPerSession,
  objectionResolutionRate,
  recommendationInputFromPayload,
  recommendationUptake,
  prospectKeyOf,
  followUpRate,
  salesCycleLengthDays,
  latestSummaryPerSession,
  selfDelta,
  MIN_SESSIONS,
  type KpiSessionRow,
  type MetricResult,
  type Layer3ScoreInput,
  type ObjectionInput,
  type RecommendationInput,
  type ProspectSessionInput,
} from "@/lib/coach/kpi/compute";
import { contextsOf } from "@/lib/coach/sessionContext";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { createAdminClient } from "@/lib/supabase/admin";

// The after-pitch score dimensions that become Layer-3 quality KPIs (real evidenced scores).
const LAYER3_KEYS = ["opener", "objection", "tone", "close", "question_rate", "next_step"] as const;

/**
 * GET /api/coach/kpi/me — the caller's OWN KPI snapshot, computed on-read (founder: on-read + cron).
 *
 * Computes live from the caller's coaching_sessions (RLS-scoped to their own rows). No DB write on read —
 * always fresh, can't sit dormant. The cron path persists snapshots for team rollup + digests. Every metric
 * carries the Understanding Gate ("building" until MIN_SESSIONS) + its sourceSessionIds for drill-down, so
 * nothing here asserts a number it can't trace to real sessions.
 */
export async function GET(req: Request) {
  // THE CALLER'S OWN CLIENT, not the cookie one. `resolveApiAuth` below widens
  // IDENTITY only - it returns an AuthContext and never a database client - so a
  // mobile Bearer caller used to authenticate here and then read every row
  // through a client with no session. RLS answered honestly: nothing. The route
  // returned 200 with zeros, and the app showed a rep with 73 sessions
  // "building". Measured against production on 10 September 2026.
  //
  // callerScopedDb's own header says "resolveApiAuth widens IDENTITY, which is
  // all the KPI routes needed". That sentence is why this route was left out of
  // the fix that repaired the session routes, and it was wrong.
  const sb = callerScopedDb(req) ?? (await createClient());
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  // Scope (founder 2026-08-29): a company owner/admin can view the WHOLE BUSINESS's aggregate — the per-rep view
  // stays "building" for a long time because outcomes are sparse per rep, but pooled across the company there is
  // enough for the objective Layer-1 numbers to show. `scope=company` requires company-admin (ctx.isAdmin); a
  // non-admin falls back to self, never leaking another company. The SAME compute runs over the pooled rows, so
  // conversion/close/win-loss/revenue are just computed across everyone's outcomes instead of one rep's.
  const scope = new URL(req.url).searchParams.get("scope");
  let agentIds: string[] = [ctx.userId];
  let effectiveScope: "self" | "company" = "self";
  // F23.8 (2026-11-26): inside the company view, ?team=<manager> narrows the pooled numbers to that manager and
  // everyone below them, the same picker as the per-rep table. Only ever narrower: the company view stays admin-only
  // (founder 2026-08-29), the chosen manager must pass the caller's tree check, and every read still runs through RLS.
  let teamId: string | null = null;
  if (scope === "company" && ctx.isAdmin) {
    // The company's sales-coach members (same set the team roster uses). RLS permits an admin same-company reads.
    // Paged (2026-12-16): a company past 1000 Sales Coach members lost the rest from its pooled numbers.
    const { data: members, error: membersErr } = await fetchAllPagedResult(
      (from, to) => sb.from("profiles").select("id").eq("company_id", ctx.companyId).not("sales_coach_role", "is", null).order("id").range(from, to),
      { label: "KPI company members" },
    );
    // A failed read is not an empty or foreign result (review 2026-12-14): it answered as not on your team or no one.
    if (membersErr) throw new Error(`[coach/kpi/me] profiles read failed: ${membersErr.message}`);
    let ids = (members ?? []).map((m) => m.id as string);
    const picked = await teamFromRequest(req, createAdminClient, ctx.companyId, (id) => (id === ctx.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
    if (!picked.ok) return NextResponse.json({ error: picked.error }, { status: picked.status });
    if (picked.members) {
      ids = ids.filter((id) => picked.members!.has(id));
      teamId = new URL(req.url).searchParams.get("team");
    }
    // A chosen team with no sales-coach members is an empty team (zero sessions), never a silent widening to the
    // company or a fall back to the caller's own numbers under the team's name.
    if (ids.length > 0 || picked.members) {
      agentIds = ids;
      effectiveScope = "company";
    }
  }

  // The scoped sessions (self, or every rep in the company for an admin's company view). RLS also permits
  // same-company reads. Paged so a high-volume set past 1000 sessions doesn't silently truncate the KPIs.
  // The rep ids go 100 a request (2026-12-16): the company view of a 400-rep company passed the gateway URL limit in
  // one `.in()`. Each session belongs to one rep, so chunks never overlap; the rows are put back in started_at, id
  // order because the self-comparison halves (selfDelta) read the pooled rows in time order.
  const data = await fetchAllPagedIn(
    agentIds,
    (chunk, from, to) =>
      sb
        .from("coaching_sessions")
        .select("id, outcome, deal_value, started_at, ended_at, audio_duration_seconds, client_label")
        .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
        .in("agent_id", chunk)
        .order("started_at", { ascending: true })
        .order("id", { ascending: true }).range(from, to),
    { label: "KPI sessions" },
  )
    .then((all) =>
      all.sort((a, b) =>
        String(a.started_at) < String(b.started_at) ? -1 : String(a.started_at) > String(b.started_at) ? 1 : String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0,
      ),
    )
    .catch(() => null);

  if (data === null) {
    return NextResponse.json({ error: "Couldn't load your sessions." }, { status: 500 });
  }

  const rows: KpiSessionRow[] = data.map((r) => ({
    sessionId: r.id as string,
    outcome: (r.outcome as KpiSessionRow["outcome"]) ?? null,
    dealValue:
      r.deal_value === null || r.deal_value === undefined ? null : Number(r.deal_value),
    startedAt: r.started_at as string,
    endedAt: (r.ended_at as string | null) ?? null,
    audioDurationSeconds: (r.audio_duration_seconds as number | null) ?? null,
  }));

  // Period (F23.8; founder "Outcome numbers only"): ?days=30|90 narrows ONLY the outcome numbers (PERIOD_METRICS) to
  // sessions started in that window; everything else below keeps its own window. Default all time, as before.
  const periodDays = parsePeriod(new URL(req.url).searchParams.get("days"));
  const periodRows = inPeriod(rows, periodDays);
  // The company's day boundary for sessions per day (a working day east of UTC spans two UTC days).
  const tz = await companyTimeZone(sb, ctx.companyId);
  const metrics: Record<string, MetricResult> = {
    conversionRate: conversionRate(periodRows),
    closeRate: closeRate(periodRows),
    winLossRatio: winLossRatio(periodRows),
    revenue: revenue(periodRows),
    avgDealSize: avgDealSize(periodRows),
    sessionsPerDay: sessionsPerDay(periodRows, tz),
    avgSessionDurationMin: avgSessionDurationMin(periodRows),
  };

  // Quota attainment (founder: monthly deals-won target). Fetch the company target (A34-guarded: a missing
  // column pre-0206, or any read error, leaves the target null → the metric reads "building", never a guess).
  let monthlyTarget: number | null = null;
  // The company target and the after-pitch scores are independent reads (one keys on companyId, the
  // other on the agent), so fetch them concurrently instead of serially. apRows feeds the Layer-3
  // block below; the quota computation right after uses only monthlyTarget. Each read's error is
  // handled exactly as before (A34-guarded target; apRows ?? []).
  const [{ data: co, error: coErr }, apRows] = await Promise.all([
    sb
      .from("companies")
      .select("sales_coach_monthly_deal_target")
      .eq("id", ctx.companyId)
      .maybeSingle(),
    // Paged (was an unbounded .select capped at 1000). after_pitch_summaries is APPEND-ONLY, so a session whose
    // after-pitch was re-generated (viewed twice, or backfilled) has MULTIPLE rows — `latestSummaryPerSession`
    // below collapses to the latest per session (the table's "current summary"), so Layer-3/objection/uptake
    // metrics count each call ONCE. `created_at` is selected to pick that latest. Ordered by the uuid `id` PK so
    // range paging returns each row once. Error handled as before (swallowed → apRows ?? [] below).
    fetchAllPagedIn(
      agentIds,
      (chunk, from, to) =>
        sb
          .from("after_pitch_summaries")
          .select("session_id, created_at, payload")
          .in("agent_id", chunk)
          .order("id")
          .range(from, to),
      { label: "KPI after-pitch summaries" },
    ).catch(() => null),
  ]);
  // A failed after-pitch read is not "no scored calls" (2026-12-15): quality, objections and uptake would read as
  // having nothing to measure. Same answer as a failed sessions read.
  if (apRows === null) return NextResponse.json({ error: "Couldn't load your sessions." }, { status: 500 });
  // Collapse the append-only rows to the latest per session BEFORE any payload metric reads them (no double-count).
  const apLatest = latestSummaryPerSession(apRows ?? []);
  if (!coErr) monthlyTarget = (co?.sales_coach_monthly_deal_target as number | null) ?? null;
  // The company's own month (tz above), the same count /team uses.
  const dealsWonThisMonth = dealsWonInMonth(rows, new Date(), tz);
  // The target is the company's: measured against one team's deals it would always read as far behind (review
  // 2026-11-26). In a team view quota has no target, and the page says the target is company-wide.
  metrics.quotaAttainment = quotaAttainment(dealsWonThisMonth, teamId ? null : monthlyTarget);

  // Self-comparison deltas (recent half − prior half) for the session-based metrics — spec principle #1.
  // These follow the period too (recent half vs prior half OF THE PERIOD), so a card never pairs a 30-day number with
  // an all-time trend.
  const deltas: Record<string, number | null> = {
    conversionRate: selfDelta(periodRows, conversionRate),
    closeRate: selfDelta(periodRows, closeRate),
    avgDealSize: selfDelta(periodRows, avgDealSize),
    sessionsPerDay: selfDelta(periodRows, (r) => sessionsPerDay(r, tz)),
    avgSessionDurationMin: selfDelta(periodRows, avgSessionDurationMin),
  };

  // Layer 3 — reuse the after-pitch evidenced scores (no new scoring). payload.scores is a
  // ScoreCategory[]. apRows was fetched above, in parallel with the company target.
  const layer3Rows: Layer3ScoreInput[] = apLatest.map((r) =>
    layer3InputFromPayload(r.session_id as string, r.payload)
  );
  for (const k of LAYER3_KEYS) metrics[`l3_${k}`] = layer3Dimension(layer3Rows, k);
  // Talk share (Layer 2) — the after-pitch already scores talk_ratio (rep's share of the talking, 0-100
  // after scaling; lower leaves more room to listen). Reuse the same evidenced-score aggregator.
  metrics.l2_talk_ratio = layer3Dimension(layer3Rows, "talk_ratio");
  // Objections per session (Layer 2) — the whole-call tally the after-pitch pass now emits, read from the SAME
  // payloads already fetched (no new read). Sessions analyzed BEFORE the tally existed return null and are
  // EXCLUDED (honest "building" until enough sessions carry a tally), never counted as a false "0 objections".
  const objectionRows: ObjectionInput[] = apLatest
    .map((r) => objectionInputFromPayload(r.session_id as string, r.payload))
    .filter((r): r is ObjectionInput => r !== null);
  metrics.objectionsPerSession = objectionsPerSession(objectionRows);
  metrics.objectionResolutionRate = objectionResolutionRate(objectionRows);
  // Recommendation uptake (Layer 4) — did last session's flagged focus improve next session? Deterministic from
  // the SAME payloads (no LLM), ordered by the session's real start time. Sessions before the tally/flag existed
  // simply carry scores; only a flagged-then-rescored pair is evaluable, else the metric honestly gates.
  const startBySession = new Map<string, string>();
  for (const r of data) startBySession.set(r.id as string, r.started_at as string);
  const recommendationRows: RecommendationInput[] = apLatest
    .map((r) =>
      recommendationInputFromPayload(r.session_id as string, startBySession.get(r.session_id as string) ?? "", r.payload)
    )
    .filter((r) => r.startedAt !== ""); // drop any summary whose session start time we can't resolve (can't order it)
  metrics.recommendationUptake = recommendationUptake(recommendationRows);
  // Prospect-level metrics (Layer 1/2) from the client_label the rep already enters (same label = same prospect,
  // normalized). No new capture — 96% of sessions carry a label and reps re-contact the same prospect. An honest
  // proxy (free-text, not an exact CRM id), so the surface frames it as such.
  const prospectRows: ProspectSessionInput[] = data.map((r) => ({
    sessionId: r.id as string,
    prospectKey: prospectKeyOf(r.client_label),
    startedAt: r.started_at as string,
    outcome: (r.outcome as KpiSessionRow["outcome"]) ?? null,
  }));
  metrics.followUpRate = followUpRate(prospectRows);
  metrics.salesCycleLength = salesCycleLengthDays(prospectRows);
  // Skill progression (Layer 4) — Δ in overall quality vs the agent's own earlier calls (value IS the delta).
  metrics.skillProgression = overallSkillProgression(layer3Rows);
  // Consistency (Layer 4) — how steady the agent's quality is call-to-call (0-100, higher = steadier).
  metrics.consistency = qualityConsistency(layer3Rows);
  // Self-comparison deltas for the quality dimensions too (spec: EACH shown against its own trajectory).
  for (const k of LAYER3_KEYS) deltas[`l3_${k}`] = layer3Delta(layer3Rows, k);
  deltas.l2_talk_ratio = layer3Delta(layer3Rows, "talk_ratio");

  // Layer 4 — cues + outcomes (from the agent's sessions). Reliance Reduction is the headline.
  const sessionIds = rows.map((r) => r.sessionId);
  if (sessionIds.length > 0) {
    // Paged (were unbounded .selects capped at 1000): these feed the RELIANCE REDUCTION headline metric +
    // cueAcceptanceRate. transcript_segments is the highest-volume table (~dozens per session), so the 1000-cap
    // was crossed at ~25-30 coached sessions — most active reps — silently dropping sessions from
    // `coachedSessions` and computing reliance over the wrong set. Ordered by each table's uuid `id` PK.
    // The id list is sent 100 at a time (fetchAllPagedIn, 2026-12-10): one `.in()` of every session a rep ever
    // recorded outgrew the URL limit at a few hundred sessions, and the `.catch(() => null)` zeroed the figures.
    const [cueRows, outcomeRows, segRows] = await Promise.all([
      fetchAllPagedIn(
        sessionIds,
        (chunk, from, to) =>
          sb.from("coaching_cues").select("id, session_id").in("session_id", chunk).order("id").range(from, to),
        { label: "my KPI cues" },
      ).catch(() => null),
      fetchAllPagedIn(
        sessionIds,
        (chunk, from, to) =>
          sb.from("coaching_cue_outcomes").select("cue_id, determination").in("session_id", chunk).order("id").range(from, to),
        { label: "my KPI cue outcomes" },
      ).catch(() => null),
      fetchAllPagedIn(
        sessionIds,
        (chunk, from, to) =>
          sb.from("coaching_transcript_segments_current").select("session_id").in("session_id", chunk).order("id").range(from, to),
        { label: "my KPI segments" },
      ).catch(() => null),
    ]);
    // A failed read is not zero cues (2026-12-15): every coached session at 0 cues reads as the rep no longer needing
    // the coach, and acceptance as nothing to accept. Same answer as a failed sessions read.
    if (cueRows === null || outcomeRows === null || segRows === null) {
      return NextResponse.json({ error: "Couldn't load your sessions." }, { status: 500 });
    }
    // "Coach ran this session" = it produced ≥1 transcript segment. A session with no segments is a
    // no-coaching call (rep didn't use the live coach) — its 0 cues are not a reliance signal, so exclude it.
    const coachedSessions = new Set((segRows ?? []).map((s) => s.session_id as string));
    const actedCueIds = new Set(
      (outcomeRows ?? [])
        .filter((o) => o.determination === "followed" || o.determination === "partial")
        .map((o) => o.cue_id as string)
    );
    const cues = (cueRows ?? []).map((c) => ({ acted: actedCueIds.has(c.id as string) }));
    metrics.cueAcceptanceRate = cueAcceptanceRate(cues);

    // Reliance reduction: per-session cue count, ordered by the agent's session timeline (rows are asc).
    const countBySession = new Map<string, number>();
    for (const c of cueRows ?? []) {
      const sid = c.session_id as string;
      countBySession.set(sid, (countBySession.get(sid) ?? 0) + 1);
    }
    const points = rows
      .filter((r) => coachedSessions.has(r.sessionId)) // coach-active sessions only
      .map((r) => ({ cueCount: countBySession.get(r.sessionId) ?? 0, sessionId: r.sessionId }));
    metrics.relianceReduction = relianceReductionFromFirstCue(points);

    // Cue-to-outcome correlation (spec #2) — per session with cues AND a win/loss outcome.
    const actedBySession = new Map<string, number>();
    for (const c of cueRows ?? []) {
      if (actedCueIds.has(c.id as string)) {
        const sid = c.session_id as string;
        actedBySession.set(sid, (actedBySession.get(sid) ?? 0) + 1);
      }
    }
    const corrRows = rows
      .filter((r) => (countBySession.get(r.sessionId) ?? 0) > 0 && (r.outcome === "sold" || r.outcome === "no_sale"))
      .map((r) => ({
        actedRate: (actedBySession.get(r.sessionId) ?? 0) / (countBySession.get(r.sessionId) as number),
        won: r.outcome === "sold",
        sessionId: r.sessionId,
      }));
    metrics.cueToOutcome = cueToOutcomeCorrelation(corrRows);
  } else {
    metrics.cueAcceptanceRate = cueAcceptanceRate([]);
    metrics.relianceReduction = relianceReductionFromFirstCue([]);
    metrics.cueToOutcome = cueToOutcomeCorrelation([]);
  }

  // Compact session lookup for drill-down (every KPI traces to the sessions that produced it).
  const sessions: Record<string, { label: string | null; startedAt: string; outcome: string | null }> = {};
  for (const r of data ?? []) {
    sessions[r.id as string] = {
      label: (r.client_label as string | null) ?? null,
      startedAt: r.started_at as string,
      outcome: (r.outcome as string | null) ?? null,
    };
  }

  return NextResponse.json({
    sessionCount: rows.length,
    minSessions: MIN_SESSIONS,
    scope: effectiveScope,
    // F23.8: the team the company numbers were narrowed to (null = the whole company), and whether this caller may
    // see pooled numbers at all — the page shows its Company switch from this verdict, never from its own guess (§2.2).
    team: teamId,
    canPool: ctx.isAdmin,
    // F23.8: which period the outcome numbers (PERIOD_METRICS) are over; null = all time. Sessions in it.
    periodDays,
    periodSessionCount: periodRows.length,
    metrics,
    deltas,
    sessions,
  });
}
