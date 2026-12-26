import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { AuthReadError, getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { isUuid } from "@/lib/api/isUuid";
import { rateLimit } from "@/lib/api/rateLimit";
import { sendToSupport } from "@/lib/support/supportRequests";

/**
 * POST /api/feedback/:id/support — send one of your own reports to EloState support (C-COM-14, 2026-12-26; 0602).
 * Safe to press twice: a report is sent once, and a second press answers `{ sent: true, already: true }`. Only the
 * report's author can send it (the insert policy), and only in their own company.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "feedback-support-send", windowMs: 60_000, max: 20 });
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
  const db = await createClient();
  const sent = await sendToSupport(db, { companyId: ctx.companyId, userId: ctx.userId, feedbackId: id });
  if (sent === "sent") return NextResponse.json({ sent: true });
  if (sent === "already") return NextResponse.json({ sent: true, already: true });
  if (sent === "refused") return NextResponse.json({ error: "Only the person who filed a report can send it to EloState support." }, { status: 403 });
  return NextResponse.json({ error: "Couldn't send it to EloState support. Try again." }, { status: 500 });
}
