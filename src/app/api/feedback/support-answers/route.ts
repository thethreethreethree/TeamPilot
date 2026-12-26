import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AuthReadError, getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { loadMyAnswers } from "@/lib/support/supportRequests";

/**
 * GET /api/feedback/support-answers — the latest EloState support answer on each report the caller sent to support
 * (C-COM-14 notifications, 2026-12-26). Drives the count on the sidebar's "My feedback": the screen compares each time
 * with when that thread was last opened on this device. In-app only, per D10. Read through the caller's own RLS client.
 * A failed read is an error, never an empty list: the sidebar then shows no count.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "feedback-support-answers", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  let ctx;
  try {
    ctx = await getCurrentAuthContext();
  } catch (e) {
    if (e instanceof AuthReadError) return NextResponse.json({ error: "Couldn't load your account just now. Try again." }, { status: 500 });
    throw e;
  }
  if (!ctx) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const answers = await loadMyAnswers(await createClient(), ctx.userId, ctx.companyId);
  if (answers === "failed") return NextResponse.json({ error: "Couldn't read EloState support's answers." }, { status: 500 });
  return NextResponse.json({ answers });
}
