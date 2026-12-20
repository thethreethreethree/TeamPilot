import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { IsoDaySchema } from "@/lib/datetime/isoDay";
import { NonNegativeMoney, PositiveMoney } from "@/lib/finance/money";

/**
 * GET  /api/finance/expenses/reports — list reports the caller may see (own, or all if finance).
 * POST /api/finance/expenses/reports — an employee creates their OWN draft report + items.
 * RLS enforces "own report" on insert; the employee_user_id is the caller.
 */
export async function GET() {
  if (!supabaseEnabled) return NextResponse.json({ reports: [] });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data, error } = await sb
    .from("fin_expense_report_summary")
    .select("id, title, status, employee_user_id, submitted_at, approved_at, reimbursed_at, total")
    .order("submitted_at", { ascending: false, nullsFirst: false });
  // A failed read is an error, never an empty answer (2026-11-23): `{ reports: … }` here read as "none".
  if (error) {
    console.error(`[finance/expenses/reports] read failed: ${error.message}`);
    return NextResponse.json({ error: "Could not load this right now." }, { status: 500 });
  }
  return NextResponse.json({ reports: data });
}

const CreateSchema = z
  .object({
    title: z.string().min(1).max(200),
    items: z
      .array(
        z.object({
          accountId: z.string().uuid(),
          description: z.string().max(300).optional(),
          category: z.string().max(80).optional(),
          amount: PositiveMoney,
          taxAmount: NonNegativeMoney.optional(),
          expenseDate: IsoDaySchema.optional(),
          receiptUrl: z.string().url().max(1000).optional(),
          costCenterId: z.string().uuid().optional(),
          projectId: z.string().uuid().optional(),
          // 0179: the problem this was spent on. Optional — untagged spend is REPORTED as untagged, never
          // spread across problems to make cost-per-outcome look more precise than it is.
          problemId: z.string().uuid().optional(),
        })
      )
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

  const { data: report, error: rErr } = await sb
    .from("fin_expense_reports")
    .insert({
      company_id: companyId,
      employee_user_id: auth.user.id,
      title: body.title,
      status: "draft",
    })
    .select("id")
    .single();
  if (rErr) {
    console.error("[expenses/reports] insert failed:", rErr.message);
    return NextResponse.json({ error: "Couldn't create the report." }, { status: 400 });
  }

  const items = body.items.map((it, i) => ({
    company_id: companyId,
    report_id: report.id,
    line_no: i + 1,
    account_id: it.accountId,
    description: it.description ?? null,
    category: it.category ?? null,
    amount: it.amount,
    tax_amount: it.taxAmount ?? 0,
    expense_date: it.expenseDate ?? null,
    receipt_url: it.receiptUrl ?? null,
    cost_center_id: it.costCenterId ?? null,
    project_id: it.projectId ?? null,
    problem_id: it.problemId ?? null,
  }));
  const { error: iErr } = await sb.from("fin_expense_items").insert(items);
  if (iErr) {
    console.error("[expenses/reports] items insert failed:", iErr.message);
    // No delete policy on expense reports (0125) and no route adds items to a draft, so the empty report stays; say
    // so plainly instead of pointing at an edit that does not exist. Titles are not unique, so creating it again works.
    return NextResponse.json({ error: "The report was saved without its items, which can't be added afterwards. Create it again.", id: report.id }, { status: 400 });
  }
  return NextResponse.json({ id: report.id });
}
