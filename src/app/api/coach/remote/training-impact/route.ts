import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { listProspects } from "@/lib/coach/remote/prospects";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { firstCompletions, programImpact, type Closed } from "@/lib/coach/remote/coachingImpact";

/**
 * GET /api/coach/remote/training-impact — for each practice scenario, the reps who completed it and the win rate on
 * their deals closed before vs after they did, over the last WINDOW_DAYS (gap C-ENAB-38; coachingImpact.programImpact).
 *   → { windowDays, programs: [{ scenarioId, title, reps, before, after }] }
 * Managers only. Every read — deals, attempts, assignments, scenario titles — goes through the CALLER's client, so the
 * reporting tree (0282's policies) decides whose practice and deals count. A failed read is a 500, never zeros.
 */
const WINDOW_DAYS = 365;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-training-impact", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const db = callerScopedDb(req) ?? (await createClient());
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
  const fail = (what: string, msg: string) => {
    console.error(`[training-impact] ${what} read failed company=${mgr.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't read the practice and deals behind this — try again." }, { status: 500 });
  };
  const deals = await listProspects(db, undefined, { companyId: mgr.companyId, lite: true });
  if (deals === null) return fail("deals", "listProspects");
  const closed: Closed[] = deals.flatMap((d) => ((d.status === "won" || d.status === "lost") && d.closedAt && d.closedAt >= since ? [{ repId: d.repId, status: d.status, closedAt: d.closedAt }] : []));

  const at = await fetchAllPagedResult<{ assignment_id: string; rep_id: string; passed: boolean | null; applied: boolean; created_at: string }>(
    (from, to) => db.from("training_attempts").select("assignment_id, rep_id, passed, applied, created_at").eq("company_id", mgr.companyId).order("id").range(from, to),
    { label: "impact attempts", maxRows: 100_000 },
  );
  if (at.error) return fail("attempts", at.error.message);
  const attempts = at.data ?? [];
  let assignments: Array<{ id: string; scenario_id: string }> = [];
  let scenarios: Array<{ id: string; title: string }> = [];
  try {
    assignments = attempts.length
      ? await fetchAllPagedIn<{ id: string; scenario_id: string }>([...new Set(attempts.map((a) => String(a.assignment_id)))], (chunk, from, to) => db.from("training_assignments").select("id, scenario_id").in("id", chunk).order("id").range(from, to), { label: "impact assignments" })
      : [];
    scenarios = assignments.length
      ? await fetchAllPagedIn<{ id: string; title: string }>([...new Set(assignments.map((a) => String(a.scenario_id)))], (chunk, from, to) => db.from("training_scenarios").select("id, title").eq("company_id", mgr.companyId).in("id", chunk).order("id").range(from, to), { label: "impact scenarios" })
      : [];
  } catch (e) {
    return fail("practice", e instanceof Error ? e.message : String(e));
  }
  const scenarioOf = new Map(assignments.map((a) => [String(a.id), String(a.scenario_id)]));
  const titleOf = new Map(scenarios.map((s) => [String(s.id), s.title]));
  const completions = firstCompletions(attempts.flatMap((a) => {
    const scenarioId = scenarioOf.get(String(a.assignment_id));
    return scenarioId ? [{ repId: String(a.rep_id), scenarioId, at: String(a.created_at), passed: a.passed, applied: a.applied }] : [];
  }));
  const programs = programImpact(closed, completions).map((p) => ({ ...p, title: titleOf.get(p.scenarioId) ?? null }));
  return NextResponse.json({ windowDays: WINDOW_DAYS, programs });
}
