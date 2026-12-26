import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AuthReadError } from "@/lib/supabase/auth-helpers";
import { requireVendorAdmin } from "@/lib/crm/vendorAuth";
import { rateLimit } from "@/lib/api/rateLimit";

/**
 * GET /api/admin/support — EloState support's inbox (C-COM-14, 2026-12-26; 0602): every report a customer sent, those
 * waiting for an answer first, then by latest activity (up to 500, 0604), with the company, the sender, and support's latest status. EloState admins only; read through
 * support_inbox(), which returns nothing to anyone else and only reports their authors chose to send.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "admin-support-inbox", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  let g;
  try {
    g = await requireVendorAdmin("The support inbox is for EloState staff only.");
  } catch (e) {
    if (e instanceof AuthReadError) return NextResponse.json({ error: "Couldn't load your account just now. Try again." }, { status: 500 });
    throw e;
  }
  if (g instanceof NextResponse) return g;
  const db = await createClient();
  const { data, error } = await db.rpc("support_inbox");
  if (error) {
    // support_inbox() refuses anyone the database does not count as EloState support. Said as a refusal, never as an
    // empty inbox, when the route's check and the database's disagree (cross-exam round 50).
    if (error.code === "42501") return NextResponse.json({ error: "The database does not count this account as EloState support, so the inbox can't be read." }, { status: 403 });
    console.error(`[admin support] inbox read failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load the support inbox. Try again." }, { status: 500 });
  }
  const rows = (data ?? []) as unknown[];
  return NextResponse.json({ requests: rows, capped: rows.length >= 500 });
}
