import { NextRequest, NextResponse } from "next/server";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { MIN_AT_LEVEL, MIN_CLOSED, oddsTable } from "@/lib/coach/remote/revenue/dealOdds";

/**
 * GET /api/coach/remote/deal-odds → { table, minClosed, minAtLevel } (0480; Gong gap C-ENG-28). How this team's closed
 * deals ended, by the last warning level each read on the nightly record — the history a deal's chance is read from
 * (dealOdds.ts). Everything through the CALLER's client: the deals' and snapshots' RLS give the deals this person can
 * see, so a rep's history is their own deals and a manager's the reps their tree allows. A failed read is a 500,
 * never an empty history (which would read as "not enough yet").
 */

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-deal-odds", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const deals = await fetchAllPagedResult<{ id: string; status: string }>(
    (f, t) => db.from("remote_prospects_current").select("id, status").in("status", ["won", "lost"]).order("id").range(f, t),
    // Review 2026-12-14: a 5,000 bound turned this into a permanent 500 once a team had closed 5,000 deals (closed deals
    // only accumulate). The helper's own backstop remains.
    { label: "closed deals (odds)" },
  );
  if (deals.error) {
    console.error(`[deal-odds] deals read failed company=${ctx.companyId}: ${deals.error.message}`);
    return NextResponse.json({ error: "Couldn't read your closed deals." }, { status: 500 });
  }
  const ids = (deals.data ?? []).map((d) => String(d.id));
  const last: Array<{ prospect_id: string; level: string }> = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await db.from("deal_last_warning").select("prospect_id, level").in("prospect_id", ids.slice(i, i + 150));
    if (error) {
      console.error(`[deal-odds] record read failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't read the nightly record." }, { status: 500 });
    }
    last.push(...((data ?? []) as Array<{ prospect_id: string; level: string }>));
  }
  return NextResponse.json({ table: oddsTable(deals.data ?? [], last), minClosed: MIN_CLOSED, minAtLevel: MIN_AT_LEVEL });
}
