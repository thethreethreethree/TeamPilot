import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { salesCoachManagerOrRefusal } from "@/lib/api/requireSalesCoachManager";

/**
 * POST /api/coach/remote/plays/[pid]/stop — a manager stops a play before its end day (gap C-AI-48, 0619). A stop is
 * its own row (sales_play_stops), never an edit of the play, and a play stops once: pressing again answers with the
 * first stop. Through the manager's own client: 0619's insert policy is the gate.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const manager = await salesCoachManagerOrRefusal(req, "Only a manager can stop a play.");
  if (manager instanceof NextResponse) return manager;
  // Per manager, after sign-in: a per-caller bucket named without the user is one bucket for everyone (supervisor round 74).
  const limited = rateLimit(req, { id: `remote-plays-stop:${manager.userId}`, windowMs: 60_000, max: 30, perCaller: true });
  if (limited) return limited;
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "That play doesn't exist." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: play, error: pErr } = await db.from("sales_plays").select("id").eq("id", pid).eq("company_id", manager.companyId).maybeSingle();
  if (pErr) {
    console.error(`[plays/stop] read failed company=${manager.companyId}: ${pErr.message}`);
    return NextResponse.json({ error: "Couldn't stop the play. It's still on. Try again." }, { status: 500 });
  }
  if (!play) return NextResponse.json({ error: "That play doesn't exist." }, { status: 404 });
  const { error } = await db.from("sales_play_stops").insert({ company_id: manager.companyId, play_id: pid });
  // Already stopped (the unique stop per play): the first stop stands, and that's what the manager asked for.
  if (error && String(error.code) !== "23505") {
    console.error(`[plays/stop] write failed company=${manager.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't stop the play. It's still on. Try again." }, { status: 500 });
  }
  const { data: stop, error: sErr } = await db.from("sales_play_stops").select("stopped_at").eq("play_id", pid).maybeSingle();
  if (sErr || !stop) return NextResponse.json({ stopped: true, stoppedAt: null });
  return NextResponse.json({ stopped: true, stoppedAt: (stop as { stopped_at: string }).stopped_at });
}
