import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { readBody } from "@/lib/api/validate";
import { finDbError } from "@/lib/finance/dbErrorResponse";
import { IsoDaySchema } from "@/lib/datetime/isoDay";
import { companyFinanceToday } from "@/lib/finance/companyToday";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { PositiveMoney } from "@/lib/finance/money";

/**
 * POST /api/finance/ar/invoices/[id]/receipt — record a payment against a sent invoice via
 * fin_record_receipt (Dr Cash / Cr AR). Over-receipt + foreign-currency are rejected by the RPC.
 */
const BodySchema = z
  .object({
    amount: PositiveMoney,
    receiptDate: IsoDaySchema.optional(),
    cashCode: z.string().max(20).optional(),
  })
  .strict();

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, BodySchema);
  if (body instanceof NextResponse) return body;

  // With no date the company day is used (2026-12-24): the one-click action on the finance page sends none, because the
  // browser day is not the ledger day for a user away from the company zone (AMD-010: the database decides "today").
  let receiptDate = body.receiptDate;
  if (!receiptDate) {
    const companyId = await getCurrentCompanyId();
    if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
    receiptDate = await companyFinanceToday(sb, companyId, "finance/ar/invoices/[id]/receipt");
  }
  const { data, error } = await sb.rpc("fin_record_receipt", {
    p_invoice_id: id,
    p_amount: body.amount,
    p_receipt_date: receiptDate,
    p_cash_code: body.cashCode ?? "1000",
  });
  if (error) {
    console.error("[ar/invoices/receipt] failed:", error.message);
    return finDbError(error, 400, "finance/ar/invoices/[id]/receipt");
  }
  return NextResponse.json({ ok: true, entryId: data });
}
