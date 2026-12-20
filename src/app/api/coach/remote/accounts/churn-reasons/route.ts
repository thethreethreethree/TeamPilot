import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { churnReasonsFor } from "@/lib/coach/remote/revenue/churnReasons";

/**
 * GET /api/coach/remote/accounts/churn-reasons → ChurnReasons (Gong gap C-CS-11): across the customers that churned (a
 * lost renewal), the risks their last account brief before churning cited, counted per account (churnReasons.ts). The
 * deals and briefs are read through the CALLER's client, and a brief is used only when its read rule lets this person
 * see it. A failed read is a 500, never an empty analysis.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-churn-reasons", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const deals = await listProspects(db, undefined, { companyId: ctx.companyId, lite: true });
  if (deals === null) return NextResponse.json({ error: "Couldn't read the deals." }, { status: 500 });
  try {
    return NextResponse.json(await churnReasonsFor(db, createAdminClient(), ctx.userId, deals));
  } catch (e) {
    console.error(`[churn-reasons] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't read the account briefs." }, { status: 500 });
  }
}
