import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { readDealActivity } from "@/lib/coach/remote/revenue/dealActivityRead";
import { activityByTier, TIER_DAYS } from "@/lib/coach/remote/revenue/activityByTier";

/**
 * GET /api/coach/remote/accounts/activity-by-tier?scope= — calls, emails or messages, and meetings over the last
 * TIER_DAYS days, by account tier (gap C-DASH-16). scope is the accounts list's: "mine" (default), "team", or a report's
 * id. The deals and their activity are read as the caller (readDealActivity, the deal board's own reader), so the tree,
 * hidden calls and the deal's RLS apply. A failed read is a 500, never a chart of quiet accounts.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-account-activity-tier", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const scope = new URL(req.url).searchParams.get("scope") || "mine";
  if (scope !== "mine" && scope !== "team" && !UUID.test(scope)) return NextResponse.json({ error: "Unknown scope." }, { status: 400 });
  const repId = scope === "team" ? undefined : scope === "mine" ? ctx.userId : scope;
  const fail = (what: string, msg: string) => {
    console.error(`[account-activity-tier] ${what} failed: ${msg}`);
    return NextResponse.json({ error: "Couldn't load activity by account tier." }, { status: 500 });
  };

  const prospects = await listProspects(db, repId, { lite: true });
  if (prospects === null) return fail("prospects", "listProspects");
  const deals = prospects.filter((p) => p.accountId).map((p) => ({ id: p.id, accountId: p.accountId, status: p.status, amount: p.amount }));
  const now = Date.now();
  if (!deals.length) return NextResponse.json({ days: TIER_DAYS, tiers: activityByTier([], [], [], now) });
  const read = await readDealActivity(db, deals.map((d) => d.id), new Date(now - TIER_DAYS * 86_400_000).toISOString());
  if (!read.ok) return fail(read.step, read.message);
  return NextResponse.json({ days: TIER_DAYS, tiers: activityByTier(deals, read.calls, read.logged, now) });
}
