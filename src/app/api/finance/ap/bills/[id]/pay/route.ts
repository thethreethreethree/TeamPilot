import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { readBody } from "@/lib/api/validate";
import { finDbError } from "@/lib/finance/dbErrorResponse";
import { IsoDaySchema } from "@/lib/datetime/isoDay";
import { PositiveMoney } from "@/lib/finance/money";
import { companyFinanceToday } from "@/lib/finance/companyToday";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";

/**
 * POST /api/finance/ap/bills/[id]/pay — pay (all or part of) an approved bill via fin_pay_bill,
 * posting Dr AP / Cr Cash. approve-capability enforced in the DB; over-payment + foreign-currency
 * settlement are rejected by the RPC.
 */
const BodySchema = z
  .object({
    amount: PositiveMoney,
    paymentDate: IsoDaySchema.optional(),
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
  let paymentDate = body.paymentDate;
  if (!paymentDate) {
    const companyId = await getCurrentCompanyId();
    if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
    paymentDate = await companyFinanceToday(sb, companyId, "finance/ap/bills/[id]/pay");
  }
  const { data, error } = await sb.rpc("fin_pay_bill", {
    p_bill_id: id,
    p_amount: body.amount,
    p_payment_date: paymentDate,
    p_cash_code: body.cashCode ?? "1000",
  });
  if (error) {
    console.error("[ap/bills/pay] failed:", error.message);
    return finDbError(error, 400, "finance/ap/bills/[id]/pay");
  }
  return NextResponse.json({ ok: true, entryId: data });
}
