import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { finDbError } from "@/lib/finance/dbErrorResponse";

/** GET/POST /api/finance/budgets — list budgets / create a budget (enter-level). */
export async function GET() {
  if (!supabaseEnabled) return NextResponse.json({ budgets: [] });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const companyId = await getCurrentCompanyId();
  if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
  const [{ data, error }, settings] = await Promise.all([
    sb.from("fin_budgets").select("id, name, fiscal_year, granularity, status").order("fiscal_year", { ascending: false }).order("id"),
    // The variance threshold the page edits is read from where it is stored, not from the first budget line: a
    // budget with no lines, or lines that load after the field, used to show 10 and save 10 over the real value
    // (review 2026-12-15).
    sb.from("fin_settings").select("variance_alert_pct").eq("company_id", companyId).maybeSingle(),
  ]);
  // A failed read is not "no budgets" (review 2026-12-14).
  if (error) {
    console.error(`[finance/budgets] list read failed: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load budgets." }, { status: 500 });
  }
  if (settings.error) {
    console.error(`[finance/budgets] threshold read failed: ${settings.error.message}`);
    return NextResponse.json({ error: "Couldn't load budgets." }, { status: 500 });
  }
  const pct = settings.data?.variance_alert_pct;
  return NextResponse.json({ budgets: data ?? [], varianceAlertPct: pct == null ? null : Number(pct) });
}

const CreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    fiscalYear: z.number().int().min(2000).max(2100),
    granularity: z.enum(["annual", "quarterly", "monthly"]).optional(),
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

  const { data, error } = await sb
    .from("fin_budgets")
    .insert({ company_id: companyId, name: body.name, fiscal_year: body.fiscalYear, granularity: body.granularity ?? "quarterly", created_by: auth.user.id })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: "Couldn't create budget (duplicate name or no permission)." }, { status: 400 });
  return NextResponse.json({ id: data.id });
}

/**
 * PATCH /api/finance/budgets — the variance alert threshold (0182).
 *
 * This existed as a settings column since 0149 and did NOTHING: nothing in the database read it, and
 * nothing in the product could write it. Dead config is worse than an absent feature — a settings column
 * IMPLIES a working control, so anyone reading the schema would reasonably conclude overspends were being
 * flagged. They were not being flagged at all.
 */
export async function PATCH(req: NextRequest) {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const b = await readBody(
    req,
    z.object({ varianceAlertPct: z.number().min(0).max(100) }).strict(),
  );
  if (b instanceof NextResponse) return b;

  const companyId = await getCurrentCompanyId();
  if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });
  const { data, error } = await sb
    .from("fin_settings")
    .update({ variance_alert_pct: b.varianceAlertPct })
    .eq("company_id", companyId)   // this company's row only; RLS still decides whether the caller may write it
    .select("company_id");
  if (error) return finDbError(error, 403, "finance/budgets");
  // No row written is not a save: say so rather than report a threshold that changed nothing (review 2026-12-15).
  if (!data?.length) return NextResponse.json({ error: "Finance settings weren't found for this company." }, { status: 404 });
  return NextResponse.json({ ok: true, varianceAlertPct: b.varianceAlertPct });
}
