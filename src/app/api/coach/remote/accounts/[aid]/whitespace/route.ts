import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { whitespace } from "@/lib/coach/remote/revenue/whitespace";

/**
 * GET /api/coach/remote/accounts/:aid/whitespace → Whitespace (Gong gap C-ACCT-22): which of the company's own product
 * lines this account has bought, has open, tried and lost, or was never offered (whitespace.ts). Everything through the
 * CALLER's client: an account they can't see is a 404, and the catalog is the product lines on the deals they can see.
 * A failed read is a 500, never an empty catalog.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ aid: string }> }) {
  const limited = rateLimit(req, { id: "remote-account-whitespace", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { aid } = await params;
  if (!UUID.test(aid)) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: acc, error } = await db.from("accounts_current").select("id").eq("id", aid).maybeSingle();
  if (error) return NextResponse.json({ error: "Couldn't read this account." }, { status: 500 });
  if (!acc) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const deals = await listProspects(db, undefined, { companyId: ctx.companyId, lite: true });
  if (deals === null) return NextResponse.json({ error: "Couldn't read the deals." }, { status: 500 });
  return NextResponse.json(whitespace(deals.filter((d) => d.accountId === aid), deals));
}
