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

/**
 * POST /api/finance/ap/pos/[id] — advance a purchase order:
 *   { action: "approve" }  — fin_approve_po (approver; SoD: not your own).
 *   { action: "convert", billNumber, billDate? } — fin_convert_po_to_bill → returns the draft bill id; with no
 *   billDate the bill is dated the company day.
 */
const BodySchema = z
  .object({
    action: z.enum(["approve", "convert"]),
    billNumber: z.string().min(1).max(100).optional(),
    billDate: IsoDaySchema.optional(),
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

  if (body.action === "approve") {
    const { error } = await sb.rpc("fin_approve_po", { p_po_id: id });
    if (error) {
      console.error("[ap/pos/approve] failed:", error.message);
      return finDbError(error, 400, "finance/ap/pos/[id]");
    }
    return NextResponse.json({ ok: true });
  }

  // convert
  if (!body.billNumber) {
    return NextResponse.json({ error: "billNumber required to convert." }, { status: 400 });
  }
  // With no date the company day is used (2026-12-24): the one-click action on the finance page sends none, because the
  // browser day is not the ledger day for a user away from the company zone (AMD-010: the database decides "today").
  let billDate = body.billDate;
  if (!billDate) {
    const companyId = await getCurrentCompanyId();
    if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
    billDate = await companyFinanceToday(sb, companyId, "finance/ap/pos/[id]");
  }
  const { data, error } = await sb.rpc("fin_convert_po_to_bill", {
    p_po_id: id,
    p_bill_number: body.billNumber,
    p_bill_date: billDate,
  });
  if (error) {
    console.error("[ap/pos/convert] failed:", error.message);
    return finDbError(error, 400, "finance/ap/pos/[id]");
  }
  return NextResponse.json({ ok: true, billId: data });
}
