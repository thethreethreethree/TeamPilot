import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { readDailyInsights } from "@/lib/coach/remote/dailyInsightsRead";
import { MIN_BASE_CALLS, MIN_GROUP_CALLS, MIN_RECENT_CALLS, MIN_REST_REPS, TOP_RULE } from "@/lib/coach/remote/dailyInsights";
import { MIN_BASELINE } from "@/lib/coach/remote/interactionAlerts";

/**
 * GET /api/coach/remote/daily-insights?days=1|7 — the managers' daily insights (Gong gap C-CI-91; dailyInsights.ts):
 * trackers whose mention rate moved most in the last 1 or 7 days against the 28 days before, the unusual calls of those
 * days (the existing interaction alerts), and how the top performers' talk stats differ from the rest. Counted on read
 * from the record (no AI, no cron, no paid call), bounded to 35 days of calls (dailyInsightsRead.ts). Every call, hit
 * and stat is read through the CALLER's client: their reporting tree, and no call hidden from them. A failed read is a
 * 500, never "nothing moved".
 */
const PERIODS = new Set([1, 7]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "daily-insights", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const days = Number(req.nextUrl.searchParams.get("days") ?? 7);
  if (!PERIODS.has(days)) return NextResponse.json({ error: "Period must be 1 or 7 days." }, { status: 400 });
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as SupabaseClient;
  const r = await readDailyInsights(db, mgr.companyId, days);
  if (!r.ok) {
    console.error(`[daily-insights] ${r.what} read failed company=${mgr.companyId}`);
    return NextResponse.json({ error: "Couldn't build today's insights." }, { status: 500 });
  }
  // Names of the reps on the unusual calls listed (at most 20 calls), through the caller's client.
  const repIds = [...new Set(r.unusual.calls.map((c) => c.repId))];
  const names = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(repIds, (chunk, from, to) => db.from("profiles").select("id, full_name").in("id", chunk).order("id").range(from, to), { label: "daily insights names" });
  if (names.error) {
    console.error(`[daily-insights] names read failed company=${mgr.companyId}: ${names.error.message}`);
    return NextResponse.json({ error: "Couldn't build today's insights." }, { status: 500 });
  }
  const nameOf = new Map((names.data ?? []).map((p) => [String(p.id), p.full_name ?? "Unnamed teammate"]));
  return NextResponse.json({
    days,
    baseDays: r.baseDays,
    calls: r.calls,
    trackers: r.trackers,
    trackersCapped: r.trackersCapped,
    unusual: { ...r.unusual, calls: r.unusual.calls.map((c) => ({ ...c, repName: nameOf.get(c.repId) ?? "Unnamed teammate" })) },
    top: r.top,
    rules: { minRecentCalls: MIN_RECENT_CALLS, minBaseCalls: MIN_BASE_CALLS, minGroupCalls: MIN_GROUP_CALLS, minRestReps: MIN_REST_REPS, minBaseline: MIN_BASELINE, topRule: TOP_RULE },
  });
}
