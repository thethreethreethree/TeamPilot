import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { supabaseEnabled } from "@/lib/supabase/config";
import { isMissingRelationError } from "@/lib/coach/v5/migrationGuard";

/**
 * GET /api/finance/ar/collections — the collections worklist: overdue invoices (days_overdue > 0)
 * with outstanding balance, most-overdue first. From the fin_ar_aging view (RLS-scoped). This is
 * the derivable half of dunning; sending reminders is an email-integration follow-up.
 */
export async function GET() {
  if (!supabaseEnabled) return NextResponse.json({ overdue: [] });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // Every row, paged (review 2026-12-14): one read stopped at 1000 rows, so the 1001st record could not be found.
  const { data, error } = await fetchAllPagedResult<Record<string, unknown>>(
    (f, t) => sb.from("fin_ar_aging").select("invoice_number, customer_name, outstanding, days_overdue").gt("days_overdue", 0).gt("outstanding", 0).order("days_overdue", { ascending: false }).order("invoice_id").range(f, t),
    { label: "finance ar/collections", maxRows: 100_000 },
  );
  if (error) {
    // Only a finance schema not yet applied degrades to empty; a real failure is a 500, so the page shows its error
    // instead of "no data" (error-as-no-data, review 2026-12-14).
    if (isMissingRelationError(error)) return NextResponse.json({ overdue: [] });
    console.error("[ar/collections] failed:", error.message);
    return NextResponse.json({ error: "Couldn't load overdue invoices." }, { status: 500 });
  }
  return NextResponse.json({ overdue: data ?? [] });
}
