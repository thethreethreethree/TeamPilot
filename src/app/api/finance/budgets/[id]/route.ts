import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { supabaseEnabled } from "@/lib/supabase/config";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { Money } from "@/lib/finance/money";

/**
 * GET   /api/finance/budgets/[id] — this budget's lines with actual + variance (fin_budget_variance).
 * POST  /api/finance/budgets/[id] — add/update a budget line (upsert by account × cost-center × period).
 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!supabaseEnabled) return NextResponse.json({ lines: [] });
  const { id } = await ctx.params;
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // 0182: is_alert is DIRECTION-AWARE (an expense breaches by going OVER, a revenue line by coming in
  // UNDER) and variance_pct is NULL against a zero budget — a percentage of nothing is undefined, and a 0
  // would classify a line that spent £40,000 against a £0 budget as perfectly on-plan.
  // Paged (review 2026-12-21): a monthly budget over 84+ accounts passes 1000 lines, and a single read cut the
  // rest off silently. budget_line_id last keeps the pages stable.
  const { data, error } = await fetchAllPagedResult<Record<string, unknown>>(
    (from, to) =>
      sb
        .from("fin_budget_variance")
        .select("budget_line_id, account_id, code, account_name, type, cost_center_id, period_index, budget, actual, variance_pct, is_alert, alert_threshold_pct")
        .eq("budget_id", id)
        .order("code")
        .order("period_index")
        .order("budget_line_id")
        .range(from, to),
    { label: "finance/budgets lines" },
  );
  // A failed read is not "this budget has no lines" (review 2026-12-14).
  if (error) {
    console.error(`[finance/budgets] lines read failed id=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load this budget." }, { status: 500 });
  }
  return NextResponse.json({ lines: data ?? [] });
}

const LineSchema = z
  .object({
    accountId: z.string().uuid(),
    costCenterId: z.string().uuid().optional(),
    periodIndex: z.number().int().min(0).max(12),
    amount: Money,
  })
  .strict();

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const { id } = await ctx.params;
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const companyId = await getCurrentCompanyId();
  if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
  const body = await readBody(req, LineSchema);
  if (body instanceof NextResponse) return body;

  const { error } = await sb
    .from("fin_budget_lines")
    .upsert(
      {
        company_id: companyId,
        budget_id: id,
        account_id: body.accountId,
        cost_center_id: body.costCenterId ?? null,
        period_index: body.periodIndex,
        amount: body.amount,
      },
      { onConflict: "budget_id,account_id,cost_center_id,period_index" }
    );
  if (error) return NextResponse.json({ error: "Couldn't save the budget line (no permission?)." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
