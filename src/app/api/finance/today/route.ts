import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readCompanyFinanceDay } from "@/lib/finance/companyToday";

/**
 * GET /api/finance/today — the company's finance day (YYYY-MM-DD), as the ledger dates entries (fin_company_today,
 * 0583). Finance pages start their date fields on it, so a user away from the company zone does not begin a day off
 * (supervisor 2026-12-24). A failed read answers 503 rather than the UTC day: the page then keeps the browser day,
 * which is right for a user in the company's zone, where the UTC day can be a day off (cross-examination 2026-12-24).
 */
export async function GET() {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const companyId = await getCurrentCompanyId();
  if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
  const today = await readCompanyFinanceDay(sb, companyId, "finance/today");
  if (!today) return NextResponse.json({ error: "Couldn't read the company day." }, { status: 503 });
  return NextResponse.json({ today });
}
