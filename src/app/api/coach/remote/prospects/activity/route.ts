import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { ACTIVITY_WEEKS, bucketActivity } from "@/lib/coach/remote/revenue/dealActivity";
import { readDealActivity } from "@/lib/coach/remote/revenue/dealActivityRead";

/**
 * GET /api/coach/remote/prospects/activity?repId= — each deal's activity by week over the last ACTIVITY_WEEKS weeks, for
 * the deal board's Activity column (gap C-DEAL-06). Same pipeline scope as /api/coach/remote/prospects (own by default,
 * a report's id, or "team").
 *
 * Every read goes through the CALLER's client, in readDealActivity (shared with the accounts' activity by tier); a
 * failed read is a 500, never a board of quiet deals.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-prospect-activity", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const asked = new URL(req.url).searchParams.get("repId");
  if (asked && asked !== "team" && !UUID.test(asked)) return NextResponse.json({ error: "Unknown rep." }, { status: 400 });
  const repId = asked === "team" ? undefined : asked || ctx.userId;
  const fail = (what: string, msg: string) => {
    console.error(`[prospect-activity] ${what} failed: ${msg}`);
    return NextResponse.json({ error: "Couldn't load the deals' activity." }, { status: 500 });
  };

  const prospects = await listProspects(db, repId, { lite: true });
  if (prospects === null) return fail("prospects", "listProspects");
  const dealIds = prospects.map((p) => p.id);
  const now = Date.now();
  if (!dealIds.length) return NextResponse.json({ weeks: ACTIVITY_WEEKS, asOf: new Date(now).toISOString(), activity: {} });
  const since = new Date(now - ACTIVITY_WEEKS * 7 * 86_400_000).toISOString();

  const read = await readDealActivity(db, dealIds, since);
  if (!read.ok) return fail(read.step, read.message);
  const { calls, logged } = read;
  return NextResponse.json({ weeks: ACTIVITY_WEEKS, asOf: new Date(now).toISOString(), activity: bucketActivity(dealIds, calls, logged, now) });
}
