import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { constantTimeEqual } from "@/lib/api/constantTime";
import { fetchAllPaged } from "@/lib/supabase/paginate";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";
import {
  conversionRate,
  closeRate,
  revenue,
  avgDealSize,
  sessionsPerDay,
  avgSessionDurationMin,
  monthKeyUtc,
  type KpiSessionRow,
  type MetricResult,
} from "@/lib/coach/kpi/compute";
import { contextsOf } from "@/lib/coach/sessionContext";
import { latestRunByAgent, pickAgentBatch } from "@/lib/coach/kpi/batch";

/**
 * GET /api/coach/kpi/compute-cron — scheduled KPI persistence (SalesCoach-KPI-System.md Phase 5).
 *
 * Computes each agent's Layer-1/2 KPIs and PERSISTS them into kpi_snapshot so the manager rollup + digests
 * can read precomputed rows (the agent's own view stays on-read/live). Service-role only (writes bypass the
 * 0205 RLS that blocks member writes). Idempotent: for period='current' it deletes an agent's existing
 * current snapshots for a metric, then inserts the fresh one — re-running converges, never duplicates.
 * Bounded batch with an honest `bounded` flag (never a silent "all done"). DORMANT until CRON_SECRET
 * is set + the cron is scheduled; nothing runs before then.
 */
export const runtime = "nodejs";
export const maxDuration = 60;

const BATCH_AGENTS = 100;
const PERIOD = "current";

const LAYER1: Record<string, (r: KpiSessionRow[]) => MetricResult> = {
  conversionRate,
  closeRate,
  revenue,
  avgDealSize,
};
const LAYER2: Record<string, (r: KpiSessionRow[]) => MetricResult> = {
  sessionsPerDay,
  avgSessionDurationMin,
};

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET not set — KPI compute disabled until configured." },
      { status: 503 }
    );
  }
  if (!constantTimeEqual(req.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const admin = createAdminClient();

  // Two periods per run: 'current' is the live value the manager rollup reads (overwritten each run); the
  // UTC-month key ('YYYY-MM') is the LONGITUDINAL baseline — within a month it converges to the latest value,
  // and once the month rolls over that row is never touched again, freezing an end-of-month snapshot. This is
  // what makes the "vs earlier months" trajectory real instead of only the on-read half-split, AND it obeys
  // Data-as-Asset: without it the daily cron would discard its own history every run. Value = cumulative
  // metric as of that month (same computation as 'current', just tagged) — a later consumer diffs the series.
  const monthKey = monthKeyUtc(new Date());
  const periods = [PERIOD, monthKey];

  // The (company, agent) pairs with >=1 in-person session, in ONE query (0535, cron review 2026-12-14). This used to
  // page through every session ever recorded just to find the agents — unbounded, and past the run's time well before
  // the pager's ceiling — and it kept one company per agent, so a person who moved companies had both companies'
  // sessions blended under one. Work is now keyed by the pair: each company's sessions are computed on their own.
  const { data: pairRows, error: pairErr } = await admin.rpc("kpi_agent_pairs", { p_contexts: [...contextsOf("sales_coach")] });
  if (pairErr) {
    console.error(`[coach/kpi/compute-cron] agent list read failed: ${pairErr.message}`);
    return NextResponse.json({ error: "KPI agent list read failed." }, { status: 500 });
  }
  const keyOf = (companyId: string, agentId: string) => `${companyId}:${agentId}`;
  const pairByKey = new Map<string, { companyId: string; agentId: string }>();
  for (const r of (pairRows ?? []) as Array<{ company_id: string; agent_id: string }>) {
    pairByKey.set(keyOf(r.company_id, r.agent_id), { companyId: r.company_id, agentId: r.agent_id });
  }
  // Rotate (review 2026-12-14): pairs with no 'current' snapshot first, then the stalest, the key as the tie-break.
  // Each run refreshes the BATCH_AGENTS most out of date, so every pair is reached within ceil(pairs / BATCH_AGENTS) runs.
  let lastRun: Map<string, string>;
  try {
    const snapRows = await fetchAllPaged<{ company_id: string; agent_id: string; computed_at: string }>(
      (from, to) =>
        admin
          .from("kpi_snapshot")
          .select("company_id, agent_id, computed_at")
          .eq("period", PERIOD)
          .order("id")
          .range(from, to),
      { label: "cron KPI last-run read" },
    );
    lastRun = latestRunByAgent(snapRows.map((r) => ({ agent_id: keyOf(r.company_id, r.agent_id), computed_at: r.computed_at })));
  } catch {
    lastRun = new Map(); // unreadable: fall back to the key order, as before
  }
  const batchKeys = pickAgentBatch([...pairByKey.keys()], lastRun, BATCH_AGENTS);
  const agents = [...new Set(batchKeys.map((k) => pairByKey.get(k)!.agentId))];

  // Batch the whole batch's sessions in ONE read, grouped by agent in memory — avoids an N+1 (a
  // separate coaching_sessions query per agent), mirroring how the /team rollup reads its team. The
  // global started_at order is preserved within each agent's subgroup (the metric fns assume ascending).
  // Paged: this cron aggregates every agent's sessions company-wide — the set crosses the 1000-row
  // cap fastest here, and a truncated read would bake wrong numbers into the persisted KPI history.
  // A34 (audit F4): degrade to wall-clock if audio_duration_seconds (0210) isn't applied yet, rather than
  // aborting the cron with 0 snapshots. Same guard as the team route; the mapper reads `?? null`.
  const loadAllSess = (durCol: string) =>
    fetchAllPaged(
      (from, to) =>
        admin
          .from("coaching_sessions")
          // Cast the dynamic select to the with-column literal so the typed client infers the row shape; the
          // without-column variant omits it at runtime and the mapper reads `?? null` (A34 degrade).
          .select(
            `id, company_id, agent_id, outcome, deal_value, started_at, ended_at${durCol}` as "id, company_id, agent_id, outcome, deal_value, started_at, ended_at, audio_duration_seconds",
          )
          .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
          .in("agent_id", agents)
          .order("started_at", { ascending: true })
          .order("id", { ascending: true }).range(from, to),
      { label: "cron KPI sessions" },
    );
  let allSessRows;
  try {
    allSessRows = await loadAllSess(", audio_duration_seconds");
  } catch (e) {
    if (isMissingColumnError(e as Parameters<typeof isMissingColumnError>[0], "audio_duration_seconds")) {
      allSessRows = await loadAllSess("");
    } else throw e;
  }
  // Grouped by (company, agent): a session counts only toward the company it was recorded in.
  const rowsByAgent = new Map<string, KpiSessionRow[]>();
  for (const s of allSessRows ?? []) {
    const aid = keyOf(s.company_id as string, s.agent_id as string);
    const list = rowsByAgent.get(aid) ?? [];
    list.push({
      sessionId: s.id as string,
      outcome: (s.outcome as KpiSessionRow["outcome"]) ?? null,
      dealValue: s.deal_value === null || s.deal_value === undefined ? null : Number(s.deal_value),
      startedAt: s.started_at as string,
      endedAt: (s.ended_at as string | null) ?? null,
      audioDurationSeconds: (s.audio_duration_seconds as number | null) ?? null,
    });
    rowsByAgent.set(aid, list);
  }

  let computed = 0;
  let snapshots = 0;
  let snapshotErrors = 0;
  let olderKept = 0;
  for (const key of batchKeys) {
    const { companyId, agentId } = pairByKey.get(key)!;
    const rows = rowsByAgent.get(key) ?? [];

    const toWrite: { metric: string; layer: number; res: MetricResult }[] = [];
    for (const [metric, fn] of Object.entries(LAYER1)) toWrite.push({ metric, layer: 1, res: fn(rows) });
    for (const [metric, fn] of Object.entries(LAYER2)) toWrite.push({ metric, layer: 2, res: fn(rows) });

    /*
     * ONE delete and ONE insert per agent (2026-10-03). This was a delete + an insert per (metric, period):
     * 6 metrics x 2 periods x 2 = 24 sequential round trips an agent. At ~200 ms each from the function, 12
     * agents took the whole 60 s budget: production logged "Task timed out after 60 seconds" on every run from
     * 2026-09-27 to 2026-10-03, and the kill landed after a delete and before its insert, so the last agents'
     * snapshots went missing each day (70 'current' rows for 12 agents x 6 metrics = 72).
     *
     * Same semantics, now per agent: clear exactly this agent's {metrics} x {current, this month} (never a frozen
     * past month — Data-as-Asset) and insert all 12 fresh rows (even a gated value:null, so "building" is a
     * recorded state).
     *
     * Insert first, then clear the older rows (2026-12-24 rerun sweep). Clearing first left a window with no row
     * for this agent, and a failed insert after the clear left none at all until the next run. Now a failed insert
     * keeps the previous rows, and the clear removes every older row of these metrics and periods except the ones
     * just written. A failed clear leaves a duplicate, which the reader drops (trajectory keeps the newest per
     * metric and month); the next run's clear removes it. Both failures are counted and logged, never silent.
     */
    const metrics = toWrite.map((w) => w.metric);
    // Each row carries the pair's company_id (kpi_agent_pairs, from the sessions themselves); the job is
    // cross-tenant by design and CRON_SECRET-gated (invariant-audit SERVICE_ROLE_TENANT_ALLOWLIST, system crons).
    const fresh = toWrite.flatMap((w) =>
      periods.map((period) => ({
        company_id: companyId,
        agent_id: agentId,
        metric: w.metric,
        layer: w.layer,
        value: w.res.value,
        period,
        sample_size: w.res.sampleSize,
        source_session_ids: w.res.sourceSessionIds,
      }))
    );
    const { data: written, error: insErr } = await admin.from("kpi_snapshot").insert(fresh).select("id, computed_at");
    if (insErr) {
      snapshotErrors += fresh.length;
      console.error(`[coach/kpi/compute-cron] snapshot insert failed for agent=${agentId}; kept the previous rows:`, insErr);
    } else {
      snapshots += fresh.length;
      const rows = (written ?? []) as { id: string; computed_at: string | null }[];
      const ids = rows.map((r) => r.id).filter((id) => typeof id === "string" && id.length > 0);
      const stamps = rows.map((r) => r.computed_at).filter((t): t is string => typeof t === "string" && !Number.isNaN(Date.parse(t)));
      // Only rows OLDER than the ones just written are cleared (cross-exam round 27). Clearing "everything but my ids"
      // let two overlapping runs each delete the other's rows and leave the agent with none; by age, the newer run's
      // rows always survive and the older run clears nothing of them.
      const earliest = stamps.length ? stamps.reduce((a, b) => (Date.parse(a) <= Date.parse(b) ? a : b)) : null;
      if (ids.length !== fresh.length || stamps.length !== fresh.length || !earliest) {
        // Without every new id and time the clear could remove what was just written: keep the older rows instead.
        olderKept += 1;
        console.error(`[coach/kpi/compute-cron] snapshot insert for agent=${agentId} returned ${ids.length} of ${fresh.length} ids; older rows kept`);
      } else {
        const { error: delErr } = await admin
          .from("kpi_snapshot")
          .delete()
          .eq("company_id", companyId)
          .eq("agent_id", agentId)
          .in("metric", metrics)
          .in("period", periods)
          .lt("computed_at", earliest)
          .not("id", "in", `(${ids.join(",")})`);
        if (delErr) {
          olderKept += 1;
          console.error(`[coach/kpi/compute-cron] clearing older snapshots failed for agent=${agentId}; the newest is read first:`, delErr);
        }
      }
    }
    computed += 1;
  }

  return NextResponse.json({
    computed,
    snapshots,
    snapshotErrors, // non-zero = some KPI snapshots were not written this run; the previous rows stay (never silent)
    olderKept, // agents whose older rows stay beside the new ones this run (the reader keeps the newest; next run clears)
    scannedAgents: pairByKey.size,
    bounded: pairByKey.size > BATCH_AGENTS, // true = more agents remain than this run covered
  }, { status: snapshotErrors > 0 ? 500 : 200 }); // dropped snapshots show as a failed run, not a quiet one
}
