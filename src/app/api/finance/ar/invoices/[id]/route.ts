import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";

/**
 * GET /api/finance/ar/invoices/[id] — an invoice's lines + its posted GL entry (drill-down /
 * traceability). RLS-scoped via the company pin on each table.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!supabaseEnabled) return NextResponse.json({ lines: [], gl: [] });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const fail = (what: string, message: string) => {
    console.error(`[finance/invoice] ${what} read failed id=${id}: ${message}`);
    return NextResponse.json({ error: "Couldn't load this invoice." }, { status: 500 });
  };

  const { data: lines, error: linesErr } = await sb
    .from("fin_invoice_lines")
    .select("line_no, revenue_account_id, description, amount, tax_amount")
    .eq("invoice_id", id)
    .order("line_no");

  const { data: posting, error: postingErr } = await sb
    .from("fin_source_postings")
    .select("entry_id")
    .eq("source_type", "ar_invoice")
    .eq("source_id", id)
    .maybeSingle();

  // Review 2026-12-14: a failed read showed "no lines" or "not posted to the ledger" — on a finance record. Now a 500.
  if (linesErr) return fail("lines", linesErr.message);
  if (postingErr) return fail("posting link", postingErr.message);
  let gl: unknown[] = [];
  if (posting?.entry_id) {
    const { data: glLines, error: glErr } = await sb
      .from("fin_journal_lines")
      .select("line_no, account_id, base_debit, base_credit, memo")
      .eq("entry_id", posting.entry_id)
      .order("line_no");
    if (glErr) return fail("ledger lines", glErr.message);
    gl = glLines ?? [];
  }

  return NextResponse.json({ lines: lines ?? [], gl });
}
