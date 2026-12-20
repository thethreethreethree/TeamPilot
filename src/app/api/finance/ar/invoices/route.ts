import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { supabaseEnabled } from "@/lib/supabase/config";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { abandonEmptyDraft } from "@/lib/finance/abandonDraft";
import { IsoDaySchema } from "@/lib/datetime/isoDay";
import { NonNegativeMoney, PositiveMoney } from "@/lib/finance/money";

/** GET/POST /api/finance/ar/invoices — list / create a DRAFT invoice + lines (RLS: view / enter). */
export async function GET() {
  if (!supabaseEnabled) return NextResponse.json({ invoices: [] });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // Every row, paged (review 2026-12-14): one read stopped at 1000 rows, so the 1001st record could not be found.
  const { data, error } = await fetchAllPagedResult<Record<string, unknown>>(
    (f, t) => sb.from("fin_invoice_summary").select("id, customer_id, invoice_number, invoice_date, due_date, currency, status, total, received").order("invoice_date", { ascending: false }).order("id").range(f, t),
    { label: "finance ar/invoices", maxRows: 100_000 },
  );
  // A failed read is an error, never an empty answer (2026-11-23): `{ invoices: … }` here read as "none".
  if (error) {
    console.error(`[finance/ar/invoices] read failed: ${error.message}`);
    return NextResponse.json({ error: "Could not load this right now." }, { status: 500 });
  }
  return NextResponse.json({ invoices: data });
}

const CreateSchema = z
  .object({
    customerId: z.string().uuid(),
    invoiceNumber: z.string().min(1).max(100),
    invoiceDate: IsoDaySchema,
    dueDate: IsoDaySchema.optional(),
    lines: z
      .array(
        z.object({
          revenueAccountId: z.string().uuid(),
          description: z.string().max(300).optional(),
          amount: PositiveMoney,
          taxAmount: NonNegativeMoney.optional(),
          costCenterId: z.string().uuid().optional(),
          projectId: z.string().uuid().optional(),
          taxCodeId: z.string().uuid().optional(),
          // 0181: if this line sells physical stock, name the item and the quantity. Issuing the invoice
          // then posts COGS for it in the same transaction as the revenue — they cannot be separated by an
          // act of forgetfulness. A line with no itemId is a services line and behaves exactly as before.
          itemId: z.string().uuid().optional(),
          qty: z.number().positive().optional(),
        })
      )
      // A line that names an item MUST state a quantity. Without it the DB would cost the sale at zero —
      // a COGS entry that posts, for 0.00, and looks entirely legitimate. The CHECK in 0181 enforces this
      // too; this is the earlier, friendlier refusal.
      .refine((ls) => ls.every((l) => !l.itemId || (l.qty ?? 0) > 0), {
        message: "A line selling stock must say how many units.",
      })
      .min(1)
      .max(200),
  })
  .strict();

export async function POST(req: NextRequest) {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const companyId = await getCurrentCompanyId();
  if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
  const body = await readBody(req, CreateSchema);
  if (body instanceof NextResponse) return body;

  const { data: inv, error: invErr } = await sb
    .from("fin_invoices")
    .insert({
      company_id: companyId,
      customer_id: body.customerId,
      invoice_number: body.invoiceNumber,
      invoice_date: body.invoiceDate,
      due_date: body.dueDate ?? null,
      status: "draft",
      created_by: auth.user.id,
    })
    .select("id")
    .single();
  if (invErr) {
    console.error("[ar/invoices] insert failed:", invErr.message);
    return NextResponse.json({ error: "Couldn't create the invoice (duplicate number or no permission)." }, { status: 400 });
  }

  const lines = body.lines.map((l, i) => ({
    company_id: companyId,
    invoice_id: inv.id,
    line_no: i + 1,
    revenue_account_id: l.revenueAccountId,
    description: l.description ?? null,
    amount: l.amount,
    tax_amount: l.taxAmount ?? 0,
    cost_center_id: l.costCenterId ?? null,
    project_id: l.projectId ?? null,
    tax_code_id: l.taxCodeId ?? null,
    item_id: l.itemId ?? null,
    qty: l.qty ?? null,
  }));
  const { error: lineErr } = await sb.from("fin_invoice_lines").insert(lines);
  if (lineErr) {
    console.error("[ar/invoices] lines insert failed:", lineErr.message);
    return abandonEmptyDraft(sb, { table: "fin_invoices", id: String(inv.id), noun: "invoice", label: "ar/invoices", lineError: lineErr });
  }
  return NextResponse.json({ id: inv.id });
}
