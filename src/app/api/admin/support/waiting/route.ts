import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AuthReadError } from "@/lib/supabase/auth-helpers";
import { requireVendorAdmin } from "@/lib/crm/vendorAuth";
import { rateLimit } from "@/lib/api/rateLimit";
import { supportWaitingCount, type InboxWaitRow } from "@/lib/support/supportWaiting";

/**
 * GET /api/admin/support/waiting — how many support requests wait on EloState support (C-COM-14 notifications,
 * 2026-12-26): never answered, or the sender wrote again after the last answer. Drives the count on the sidebar's
 * "Support requests", in-app per D10. Read through support_inbox(), which lists the waiting requests first and stops at
 * 500 (0604), so the count is exact unless all 500 listed are waiting; only then does `atLeast` say there may be more. A failed read is an error, never a zero: the sidebar then shows no count.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "admin-support-waiting", windowMs: 60_000, max: 120 });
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
    if (error.code === "42501") return NextResponse.json({ error: "The database does not count this account as EloState support, so the inbox can't be read." }, { status: 403 });
    console.error(`[admin support waiting] inbox read failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't count the support requests." }, { status: 500 });
  }
  const rows = (data ?? []) as InboxWaitRow[];
  const waiting = supportWaitingCount(rows);
  return NextResponse.json({ waiting, atLeast: rows.length >= 500 && waiting === rows.length });
}
