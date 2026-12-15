import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { listProspects } from "@/lib/coach/remote/prospects";
import { readRiskLimits } from "@/lib/coach/remote/revenue/riskLimits";
import { focusDeals } from "@/lib/coach/remote/routine";
import { companyTimeZone, dayIn } from "@/lib/coach/remote/revenue/daily";

/**
 * GET /api/coach/remote/focus-deals?team=<manager> — the deals a sales leader should review this week (gap C-DEAL-76):
 * open deals dealRisk calls at risk at the company's limits, biggest first (routine.ts focusDeals). Managers only; the
 * deals are read through the CALLER's client (their tree), then narrowed to the chosen team — never widened.
 * A failed read is a 500, never "nothing to review".
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-focus-deals", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const scope = await teamFromRequest(req, createAdminClient, mgr.companyId, (id) => (id === mgr.userId ? Promise.resolve(true) : treeAllowsRepChecked(req, id)));
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const db = callerScopedDb(req) ?? (await createClient());
  const deals = await listProspects(db);
  if (deals === null) return NextResponse.json({ error: "Couldn't load the deals." }, { status: 500 });
  let limits;
  try {
    limits = (await readRiskLimits(db, mgr.companyId)).limits;
  } catch (e) {
    console.error(`[focus-deals] limits read failed company=${mgr.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the warning limits." }, { status: 500 });
  }
  const inTeam = deals.filter((d) => !scope.members || scope.members.has(d.repId));
  const tz = await companyTimeZone(db, mgr.companyId);
  return NextResponse.json(focusDeals(inTeam, dayIn(tz, new Date()), limits, tz));
}
