import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";

/**
 * POST /api/coach/remote/competitions/[id]/cancel — managers cancel a competition (0498). The competition row is never
 * edited or deleted (§3.1); the cancel is its own row, one per competition. Only the manager who set it up, or a
 * company admin, may cancel it. Pinned to the caller's company: another company's competition is "not found".
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-competitions-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const manager = await requireSalesCoachManager(req);
  if (!manager) return NextResponse.json({ error: "Only a manager can cancel a competition." }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const admin = createAdminClient();
  const { data: c, error: cErr } = await admin.from("remote_competitions").select("id, created_by").eq("company_id", manager.companyId).eq("id", id).maybeSingle();
  if (cErr) {
    console.error(`[competitions] cancel lookup failed company=${manager.companyId}: ${cErr.message}`);
    return NextResponse.json({ error: "Couldn't cancel it." }, { status: 500 });
  }
  if (!c) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (String(c.created_by) !== manager.userId && !(await resolveApiAuth(req))?.isAdmin) {
    return NextResponse.json({ error: "Only the manager who set it up, or an admin, can cancel it." }, { status: 403 });
  }
  const { error } = await admin.from("remote_competition_cancels").insert({ competition_id: id, company_id: manager.companyId, cancelled_by: manager.userId });
  // Already cancelled: the unique key holds the first cancel; a second is the same answer, not an error.
  if (error && String(error.code) !== "23505") {
    console.error(`[competitions] cancel failed company=${manager.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't cancel it." }, { status: 500 });
  }
  if (!error) await recordAudit(admin, { companyId: manager.companyId, actorId: manager.userId, action: "competition.cancel", objectType: "competition", objectId: id });
  return NextResponse.json({ cancelled: true });
}
