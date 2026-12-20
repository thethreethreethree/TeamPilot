import { NextRequest, NextResponse } from "next/server";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { missRates, RECENT_SCORED, type Need } from "@/lib/coach/remote/repNeeds";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedIn, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";

/**
 * GET /api/coach/remote/rep-needs — what each rep this manager may train misses most (C-ENAB-44; repNeeds.ts, 0326).
 *   → { reps: [{ repId, needs: [{ elementId, rate, misses, graded }] }], truncated, readReps, totalReps }, weakest first; a
 *   rep with no pattern yet has none. Past MAX_REPS the rest are not read, and the page says so (truncated).
 * The reps are the Assign picker's (active, the reporting tree's verdict, never the manager). Each rep's last
 * RECENT_SCORED scored phone/video calls and their grades are read through the CALLER's client (RLS decides what the
 * manager may see). A tree or grade read that fails is a 5xx, never "no needs". Managers only. Company-pinned.
 */
const MAX_REPS = 500;
const LANES = 10;
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-rep-needs", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const admin = createAdminClient();
  const { data, error } = await fetchAllPagedResult<{ id: string }>(
    (from, to) => admin.from("profiles").select("id").eq("company_id", mgr.companyId).eq("status", "active").order("id", { ascending: true }).range(from, to),
    { label: "rep-needs people", maxRows: 50_000 },
  );
  if (error) return NextResponse.json({ error: "Couldn't load your team." }, { status: 500 });
  const others = (data ?? []).map((p) => String(p.id)).filter((id) => id !== mgr.userId);
  const allowed = await treeFilterRepsChecked(req, others);
  if (allowed === null) return NextResponse.json({ error: "Couldn't check your reporting tree — try again." }, { status: 503 });
  const reps = allowed.slice(0, MAX_REPS);
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    // One small read per rep, LANES at a time (review 2026-12-20: all of them at once opened up to MAX_REPS requests).
    const pitchesByRep: Array<{ repId: string; ids: string[] }> = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(LANES, reps.length) }, async () => {
      while (next < reps.length) {
        const repId = String(reps[next++]);
        const { data: p, error: e } = await db.from("pitch_scores_by_channel").select("id").eq("rep_id", repId).in("channel", [...REMOTE_CONTEXTS]).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(RECENT_SCORED);
        if (e) throw new Error(e.message);
        pitchesByRep.push({ repId, ids: ((p ?? []) as Array<{ id: string }>).map((x) => String(x.id)) });
      }
    }));
    const repOf = new Map<string, string>();
    for (const r of pitchesByRep) for (const id of r.ids) repOf.set(id, r.repId);
    const grades = await fetchAllPagedIn<{ pitch_id: string; element_id: string; grade: string }>(
      [...repOf.keys()],
      (chunk, from, to) => db.from("pitch_score_elements").select("pitch_id, element_id, grade").in("pitch_id", chunk).order("id", { ascending: true }).range(from, to),
      { label: "rep-needs grades", maxRows: 100_000 },
    );
    const byRep = new Map<string, Array<{ elementId: string; grade: string }>>();
    for (const g of grades) {
      const rep = repOf.get(String(g.pitch_id));
      if (rep) byRep.set(rep, [...(byRep.get(rep) ?? []), { elementId: String(g.element_id), grade: String(g.grade) }]);
    }
    const out = reps.map((repId) => ({ repId, needs: [...missRates(byRep.get(repId) ?? []).values()].sort((a: Need, b: Need) => b.rate - a.rate || b.misses - a.misses) }));
    return NextResponse.json({ reps: out, truncated: allowed.length > MAX_REPS, readReps: reps.length, totalReps: allowed.length });
  } catch (e) {
    console.error(`[rep-needs] read failed company=${mgr.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't read your team's scored calls — try again." }, { status: 500 });
  }
}
