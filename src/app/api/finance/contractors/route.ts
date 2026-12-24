import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { readBody } from "@/lib/api/validate";
import { finDbError, finNothingChanged } from "@/lib/finance/dbErrorResponse";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { companyFinanceToday } from "@/lib/finance/companyToday";

/**
 * Contractor / 1099 reporting (0170).
 *
 * GET  ?year=2026 — the filing worksheet + the blockers standing between it and a filing.
 * POST — mark a vendor as 1099-reportable (or not), and record their TIN.
 *
 * The figures here are read from views that compute CASH PAID in the calendar year from the ledger's
 * server-computed base amounts. This route does no arithmetic of its own — a second implementation of the
 * total would be a second thing to be wrong, and the wrong one would be the one on the tax form.
 */

async function defaultTaxYear(sb: Awaited<ReturnType<typeof createClient>>): Promise<number> {
  // A failed profile read only costs the default (the UTC day, as before); it must not refuse the worksheet.
  const companyId = await getCurrentCompanyId().catch((e: unknown) => {
    console.error("[finance/contractors] company read for the default year failed:", e instanceof Error ? e.message : e);
    return null;
  });
  const today = companyId ? await companyFinanceToday(sb, companyId, "finance/contractors") : new Date().toISOString().slice(0, 10);
  const y = Number(today.slice(0, 4));
  return today.slice(5, 7) === "01" ? y - 1 : y;
}

export async function GET(req: NextRequest) {
  if (!supabaseEnabled) return NextResponse.json({ rows: [], blockers: [] });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const url = new URL(req.url);
  // Default to the year that is actually being filed: 1099s for year Y are filed in early Y+1, so in
  // January the user almost always wants LAST year, not this one. January is the company's January (the ledger's
  // day, 0583), not the server clock's, which is UTC and turns the month hours early for a company west of it.
  const sent = url.searchParams.get("year");
  const year = Number(sent ?? (await defaultTaxYear(sb)));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return NextResponse.json({ error: "Invalid year." }, { status: 400 });
  }

  const [ws, blockers, vendors] = await Promise.all([
    sb
      .from("fin_1099_worksheet")
      .select("vendor_id, vendor_name, tax_id, tax_classification, payment_count, total_paid, meets_threshold, missing_tax_id")
      .eq("tax_year", year)
      .order("total_paid", { ascending: false }),
    sb.rpc("fin_1099_readiness", { p_year: year }),
    sb.from("fin_vendors").select("id, name, is_1099, tax_id, tax_classification").order("name"),
  ]);

  if (ws.error) return NextResponse.json({ error: "Could not load the 1099 worksheet." }, { status: 500 });
  // The vendor list is what 1099 flags are set on; a failed read is not "no vendors" (review 2026-12-14).
  if (vendors.error) {
    console.error(`[finance/contractors] vendor read failed user=${auth.user.id}: ${vendors.error.message}`);
    return NextResponse.json({ error: "Could not load the 1099 worksheet." }, { status: 500 });
  }

  return NextResponse.json({
    year,
    rows: ws.data ?? [],
    // If the readiness check itself failed we say so — reporting "no blockers" because the query errored
    // would tell the user their filing is clean at the exact moment we cannot see whether it is.
    blockers: blockers.error ? null : (blockers.data ?? []),
    blockersUnknown: Boolean(blockers.error),
    vendors: vendors.data ?? [],
  });
}

const Schema = z
  .object({
    vendorId: z.string().uuid(),
    is1099: z.boolean(),
    taxId: z.string().max(50).optional(),
    taxClassification: z.enum(["individual", "sole_prop", "partnership", "llc", "corp"]).optional(),
  })
  .strict();

export async function POST(req: NextRequest) {
  if (!supabaseEnabled) return NextResponse.json({ error: "Live mode required." }, { status: 400 });
  const sb = await createClient();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const b = await readBody(req, Schema);
  if (b instanceof NextResponse) return b;

  // 1099 eligibility is a DECLARATION about a legal relationship, never an inference. We do not derive it
  // from the vendor's name, their payment pattern, or whether they look like a person — a sole trader may
  // not be reportable and a company certainly isn't. A human with authority states it, on the record.
  const patch: Record<string, unknown> = { is_1099: b.is1099 };
  if (b.taxId !== undefined) patch.tax_id = b.taxId.trim() || null;
  if (b.taxClassification !== undefined) patch.tax_classification = b.taxClassification;

  const { data: changed, error } = await sb.from("fin_vendors").update(patch).eq("id", b.vendorId).select("id");
  // RLS decides who may write a vendor; its refusal is the authoritative one — and it refuses by touching no row.
  if (error) return finDbError(error, 403, "finance/contractors");
  if (!changed?.length) return finNothingChanged();
  return NextResponse.json({ ok: true });
}
