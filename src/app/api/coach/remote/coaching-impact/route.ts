import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { listProspects } from "@/lib/coach/remote/prospects";
import { fetchAllPagedIn, fetchAllPagedResult, fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { coachedMonths, coachingImpact, type Closed } from "@/lib/coach/remote/coachingImpact";

/**
 * GET /api/coach/remote/coaching-impact[?team=<manager>] — win rate on each rep's deals closed in months they were
 * coached vs months they weren't, over the last WINDOW_DAYS (gap C-ENAB-47; coachingImpact.ts). Managers only.
 *   → { windowDays, team: { coached, notCoached }, reps: [{ repId, repName, coached, notCoached, coachedMonths }] }
 * Every read — deals, plans and their ends, coached marks and the patterns they belong to, names — goes through the
 * CALLER's client, so RLS (the reporting tree) decides whose deals and coaching are counted. ?team narrows, never widens
 * (teamScope). A failed read is a 500, never a table of zeros.
 */
const WINDOW_DAYS = 365;
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-coaching-impact", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const inTeam = (id: string) => !scope.members || scope.members.has(id);
  const db = callerScopedDb(req) ?? (await createClient());
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();
  const fail = (what: string, msg: string) => {
    console.error(`[coaching-impact] ${what} read failed company=${mgr.companyId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't read the deals and coaching behind this — try again." }, { status: 500 });
  };

  const deals = await listProspects(db, undefined, { companyId: mgr.companyId, lite: true });
  if (deals === null) return fail("deals", "listProspects");
  const closed: Closed[] = deals.flatMap((d) =>
    (d.status === "won" || d.status === "lost") && d.closedAt && d.closedAt >= since && inTeam(d.repId) ? [{ repId: d.repId, status: d.status, closedAt: d.closedAt }] : []);

  const plans = await fetchAllPagedResult<{ id: string; rep_id: string; created_at: string }>(
    (from, to) => db.from("coaching_plans").select("id, rep_id, created_at").eq("company_id", mgr.companyId).order("id").range(from, to),
    { label: "impact plans", maxRows: 50_000 },
  );
  if (plans.error && !MISSING.has(String((plans.error as { code?: string }).code))) return fail("plans", plans.error.message);
  const planRows = plans.error ? [] : plans.data ?? [];
  let ends: Array<{ plan_id: string; created_at: string }> = [];
  let marks: Array<{ pattern_id: string; created_at: string }> = [];
  let patterns: Array<{ id: string; rep_id: string }> = [];
  try {
    ends = planRows.length
      ? await fetchAllPagedIn<{ plan_id: string; created_at: string }>(planRows.map((p) => String(p.id)), (chunk, from, to) => db.from("coaching_plan_ends").select("plan_id, created_at").in("plan_id", chunk).order("id").range(from, to), { label: "impact plan ends" })
      : [];
    const m = await fetchAllPagedResult<{ pattern_id: string; created_at: string }>(
      (from, to) => db.from("pattern_events").select("pattern_id, created_at").eq("kind", "coached").gte("created_at", since).order("id").range(from, to),
      { label: "impact coached marks", maxRows: 50_000 },
    );
    if (m.error) throw new Error(m.error.message);
    marks = m.data ?? [];
    patterns = marks.length
      ? await fetchAllPagedIn<{ id: string; rep_id: string }>([...new Set(marks.map((x) => String(x.pattern_id)))], (chunk, from, to) => db.from("patterns").select("id, rep_id").in("id", chunk).order("id").range(from, to), { label: "impact patterns" })
      : [];
  } catch (e) {
    return fail("coaching", e instanceof Error ? e.message : String(e));
  }
  const endOf = new Map(ends.map((e) => [String(e.plan_id), String(e.created_at)]));
  const repOfPattern = new Map(patterns.map((p) => [String(p.id), String(p.rep_id)]));
  const coached = coachedMonths({
    plans: planRows.map((p) => ({ repId: String(p.rep_id), createdAt: String(p.created_at), endedAt: endOf.get(String(p.id)) ?? null })),
    coachedMarks: marks.flatMap((x) => { const rep = repOfPattern.get(String(x.pattern_id)); return rep ? [{ repId: rep, at: String(x.created_at) }] : []; }),
    now: new Date().toISOString(),
    since,
  });
  const impact = coachingImpact(closed, coached);
  const ids = impact.reps.map((r) => r.repId);
  let names = new Map<string, string | null>();
  if (ids.length) {
    const { data, error } = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(ids, (k, f, t) => db.from("profiles").select("id, full_name").in("id", k).order("id").range(f, t), { label: "coaching-impact names" });
    if (error) return fail("names", error.message);
    names = new Map(((data ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));
  }
  return NextResponse.json({ windowDays: WINDOW_DAYS, team: impact.team, reps: impact.reps.map((r) => ({ ...r, repName: names.get(r.repId) ?? null })) });
}
