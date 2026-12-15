import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { isMissingRelationError } from "@/lib/coach/v5/migrationGuard";
import { isRealDay } from "@/lib/datetime/isoDay";

/**
 * GET /api/finance/statements?from=YYYY-MM-DD&to=YYYY-MM-DD — Trial Balance + P&L + Balance Sheet.
 * from/to are optional (0144): P&L covers [from,to]; Balance Sheet + Trial Balance are as-of `to`.
 * Omitting both = all-time (unchanged). Only well-formed dates are forwarded.
 */
export async function GET(req: NextRequest) {
  if (!supabaseEnabled) return NextResponse.json({ statements: null });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  const args: Record<string, string> = {};
  if (isRealDay(from)) args.p_from = from;
  if (isRealDay(to)) args.p_to = to;
  const { data, error } = await sb.rpc("fin_statements", args);
  if (error) {
    // Only a finance schema not yet applied degrades to empty; a real failure is a 500, so the page shows its error
    // instead of "no data" (error-as-no-data, review 2026-12-14).
    if (isMissingRelationError(error) || error.code === "42883") return NextResponse.json({ statements: null });
    console.error("[finance/statements] failed:", error.message);
    return NextResponse.json({ error: "Couldn't load the statements." }, { status: 500 });
  }
  return NextResponse.json({ statements: data });
}
