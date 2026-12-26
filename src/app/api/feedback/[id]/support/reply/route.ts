import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { AuthReadError, getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { isUuid } from "@/lib/api/isUuid";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody, SupportReplySchema } from "@/lib/api/validate";

/**
 * POST /api/feedback/:id/support/reply — the sender answers EloState support on their sent report (C-COM-14,
 * 2026-12-26; 0602). A note, never a status. Only the person who sent the report can reply (the insert policy); their
 * colleagues read the thread. Each press adds a note, so the screen reads the thread back after a lost answer before
 * offering to send again.
 */
// The reply box holds a lost reply for this long before calling it unsaved (SUPPORT_WRITE_MAX_S; cross-exam round 50).
export const maxDuration = 15;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "feedback-support-reply", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  let ctx;
  try {
    ctx = await getCurrentAuthContext();
  } catch (e) {
    if (e instanceof AuthReadError) return NextResponse.json({ error: "Couldn't load your account just now. Try again." }, { status: 500 });
    throw e;
  }
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, SupportReplySchema);
  if (body instanceof NextResponse) return body;
  const db = await createClient();
  const { data: reqRow, error: rErr } = await db.from("support_requests").select("id, sent_by").eq("feedback_id", id).eq("company_id", ctx.companyId).maybeSingle();
  if (rErr) {
    console.error(`[support reply] request read failed feedback=${id}: ${rErr.message}`);
    return NextResponse.json({ error: "Couldn't read this request. Try again." }, { status: 500 });
  }
  if (!reqRow) return NextResponse.json({ error: "This report hasn't been sent to EloState support." }, { status: 404 });
  if ((reqRow as { sent_by: string | null }).sent_by !== ctx.userId) return NextResponse.json({ error: "Only the person who sent this report can reply on it." }, { status: 403 });
  const { error } = await db.from("support_request_events").insert({ request_id: (reqRow as { id: string }).id, status: null, note: body.note, by_id: ctx.userId, by_support: false });
  if (error) {
    console.error(`[support reply] insert failed feedback=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't send your reply. Try again." }, { status: 500 });
  }
  return NextResponse.json({ replied: true });
}
