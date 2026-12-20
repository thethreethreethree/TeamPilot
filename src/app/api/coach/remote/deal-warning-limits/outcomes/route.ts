import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";
import { listProspects } from "@/lib/coach/remote/prospects";
import { warningOutcomes } from "@/lib/coach/remote/revenue/warningOutcomes";

/**
 * GET /api/coach/remote/deal-warning-limits/outcomes — how each deal warning turned out (gap C-DEAL-28;
 * warningOutcomes.ts): for the deals closed in the last 365 days, the win rate of those that carried each warning on
 * any night, against those that never did. Read through the CALLER's client — the deals and nightly records they may
 * see (a rep their own, a manager their tree). A failed read is a 500, never a table of zeros.
 */
const WINDOW_DAYS = 365;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "deal-warning-outcomes", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const deals = await listProspects(db, undefined, { lite: true });
  if (deals === null) return NextResponse.json({ error: "Couldn't load the deals." }, { status: 500 });
  const since = Date.now() - WINDOW_DAYS * 86_400_000;
  const closed = deals.flatMap((d) => (d.status !== "open" && d.closedAt && Date.parse(d.closedAt) >= since ? [{ id: d.id, status: d.status as "won" | "lost" }] : []));
  let snapshots: Array<{ prospect_id: string; reasons: string[] }> = [];
  if (closed.length) {
    try {
      snapshots = await fetchAllPagedIn<{ id: number; prospect_id: string; reasons: string[] }>(
        closed.map((d) => d.id),
        (chunk, from, to) => db.from("deal_warning_snapshots").select("id, prospect_id, reasons").in("prospect_id", chunk).order("id").range(from, to),
        { label: "warning snapshots" },
      );
    } catch (e) {
      console.error(`[warning-outcomes] snapshots read failed user=${ctx.userId}: ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't load the warning history." }, { status: 500 });
    }
  }
  return NextResponse.json({ ...warningOutcomes(closed, snapshots), windowDays: WINDOW_DAYS });
}
