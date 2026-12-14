import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api/validate";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";

/**
 * GET  /api/coach/sales-session/quota — the company's monthly deals-won target (for the KPI Quota metric).
 * PATCH /api/coach/sales-session/quota — { target: number|null } — MANAGER only (company-scoped).
 *
 * Founder-confirmed 2026-07-30: quota is a monthly deals-won target per rep, company-wide. A34-guarded: if
 * migration 0206 isn't applied, GET returns null (metric stays "building") and PATCH returns a soft 409.
 */

const PatchSchema = z.object({ target: z.number().int().positive().max(100000).nullable() }).strict();

// TAKES THE REQUEST NOW, and it did not before - `export async function GET()`
// cannot see an Authorization header even in principle, so this route could
// never have answered the app. Measured against production on 10 September
// 2026: 401 "Not authenticated." to a valid mobile token.
export async function GET(req: NextRequest) {
  const sb = callerScopedDb(req) ?? (await createClient());
  const ctx = (await getCurrentAuthContext()) ?? (await resolveApiAuth(req));
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const { data, error } = await sb
    .from("companies")
    .select("sales_coach_monthly_deal_target")
    .eq("id", ctx.companyId)
    .maybeSingle();
  if (error) {
    if (isMissingColumnError(error, "sales_coach_monthly_deal_target")) {
      return NextResponse.json({ target: null, degraded: true });
    }
    // Don't leak the raw DB error to the client (CWE-209) — log server-side, return a generic message.
    console.error("[quota GET] failed to read target:", error);
    return NextResponse.json({ error: "Couldn't load the quota target." }, { status: 500 });
  }
  return NextResponse.json({ target: (data?.sales_coach_monthly_deal_target as number | null) ?? null });
}

export async function PATCH(req: NextRequest) {
  const sb = callerScopedDb(req) ?? (await createClient());
  const ctx = (await getCurrentAuthContext()) ?? (await resolveApiAuth(req));
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  // Manager gate (a rep can't set the team's quota).
  const { data: me, error: meErr } = await sb
    .from("profiles")
    .select("role, sales_coach_role, company_id")
    .eq("id", ctx.userId)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (meErr) throw new Error(`[coach/sales-session/quota] caller profile read failed: ${meErr.message}`);
  if (
    !isSalesCoachManager({
      role: (me?.role as string | null) ?? null,
      sales_coach_role: (me?.sales_coach_role as string | null) ?? null,
      company_id: (me?.company_id as string | null) ?? null,
    })
  ) {
    return NextResponse.json({ error: "Only a manager can set the quota target." }, { status: 403 });
  }

  const body = await readBody(req, PatchSchema);
  if (body instanceof NextResponse) return body;

  const { error } = await sb
    .from("companies")
    .update({ sales_coach_monthly_deal_target: body.target })
    .eq("id", ctx.companyId);
  if (error) {
    if (isMissingColumnError(error, "sales_coach_monthly_deal_target")) {
      return NextResponse.json(
        { error: "Quota target isn't available yet (migration 0206 pending)." },
        { status: 409 }
      );
    }
    // Don't leak the raw DB error to the client (CWE-209) — log server-side, return a generic message.
    console.error("[quota PATCH] failed to write target:", error);
    return NextResponse.json({ error: "Couldn't save the quota target." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, target: body.target });
}
