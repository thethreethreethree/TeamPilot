import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { DEFAULT_RISK_LIMITS, RISK_LIMIT_BOUNDS } from "@/lib/coach/remote/dealRisk";
import { readRiskLimits, validLimits } from "@/lib/coach/remote/revenue/riskLimits";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * /api/coach/remote/deal-warning-limits — the company's deal-warning limits (R4, 0407; Gong F20.5).
 *   GET → { limits, custom, defaults, bounds } — anyone in the company.
 *   POST { quietDays, ghostedDays, minContacts, fewContactsAfterDays, closeWindowDays } — a manager or admin (the
 *        database decides: the insert policy, as for the stage list). Appends a row; the latest is in force.
 * Through the caller's own client.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "deal-warning-limits-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    const { limits, custom } = await readRiskLimits(db, ctx.companyId);
    return NextResponse.json({ limits, custom, defaults: DEFAULT_RISK_LIMITS, bounds: RISK_LIMIT_BOUNDS });
  } catch (e) {
    console.error(`[deal-warning-limits] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : e}`);
    return NextResponse.json({ error: "Couldn't load the warning limits." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "deal-warning-limits-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = (await readJsonObject(req).catch(() => null)) as Record<string, unknown> | null;
  if (!body || !validLimits(body)) return NextResponse.json({ error: "Each limit is a whole number within its range." }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { error } = await db.from("deal_warning_limits").insert({
    company_id: ctx.companyId,
    quiet_days: body.quietDays,
    ghosted_days: body.ghostedDays,
    min_contacts: body.minContacts,
    few_contacts_after_days: body.fewContactsAfterDays,
    close_window_days: body.closeWindowDays,
    actor_id: ctx.userId,
  });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can change the warning limits." }, { status: 403 });
    console.error(`[deal-warning-limits] save failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save. Nothing changed." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
