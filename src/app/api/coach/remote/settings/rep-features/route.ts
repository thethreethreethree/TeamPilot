import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { REP_FEATURE_KEYS, parseRepFeatures } from "@/lib/coach/remote/repFeatures";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * /api/coach/remote/settings/rep-features — which hidden Remote Sales features this company's reps see (0497;
 * founder "Online sales coach revision", 2026-12-13: hide, never delete; show again after the onboarding call).
 * GET — anyone in the company: { shown, canManage }. No row = nothing extra shown. Before 0497 it says so (notReady)
 *       and shows nothing extra — the true state of a switch not installed yet.
 * PUT — company admins: { shown: string[] } of known keys appends a row (a change never overwrites, §3.1) and an audit
 *       row. An unknown key is a 400, never dropped quietly.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const NOT_APPLIED = "Showing hidden features to reps is waiting on database migration 0497.";

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-rep-features-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data, error } = await createAdminClient()
    .from("company_rep_features")
    .select("shown, created_at")
    .eq("company_id", ctx.companyId)
    .order("id", { ascending: false })
    .limit(1);
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ shown: [], canManage: ctx.isAdmin, notReady: NOT_APPLIED });
    console.error(`[rep-features] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load which features reps see." }, { status: 500 });
  }
  const row = (data ?? [])[0] as { shown: unknown; created_at: string } | undefined;
  return NextResponse.json({ shown: parseRepFeatures(row?.shown), canManage: ctx.isAdmin, setAt: row?.created_at ?? null });
}

export async function PUT(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-rep-features-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can change what reps see." }, { status: 403 });
  let b: { shown?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  if (!Array.isArray(b.shown) || b.shown.some((k) => typeof k !== "string" || !(REP_FEATURE_KEYS as readonly string[]).includes(k))) {
    return NextResponse.json({ error: `shown must be a list of: ${REP_FEATURE_KEYS.join(", ")}.` }, { status: 400 });
  }
  const shown = parseRepFeatures(b.shown);
  const admin = createAdminClient();
  const { error } = await admin.from("company_rep_features").insert({ company_id: ctx.companyId, shown, set_by: ctx.userId });
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: NOT_APPLIED }, { status: 503 });
    console.error(`[rep-features] write failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save which features reps see." }, { status: 500 });
  }
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "rep_features.set", objectType: "company", objectId: ctx.companyId, meta: { shown } });
  return NextResponse.json({ shown });
}
