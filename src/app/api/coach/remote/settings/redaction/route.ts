import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { recordAudit } from "@/lib/audit/recordAudit";
import { forgetRedactionSetting, healthRedactionOn } from "@/lib/coach/remote/redactionSettings";

/**
 * /api/coach/remote/settings/redaction — health-detail redaction for the company (RSS Phase 13, 0404; Gong F33.4).
 *   GET → { healthDetails, canEdit } — anyone in the company (reps see what their calls' transcripts lose).
 *   POST { healthDetails } — a company admin only; appends a row (the latest is in force) and audits it. Applies to
 *   lines stored from now on.
 */
const Body = z.object({ healthDetails: z.boolean() });

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "redaction-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    return NextResponse.json({ healthDetails: await healthRedactionOn(createAdminClient(), ctx.companyId), canEdit: ctx.isAdmin });
  } catch (e) {
    console.error(`[redaction] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : e}`);
    return NextResponse.json({ error: "Couldn't load the redaction setting." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "redaction-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can change redaction." }, { status: 403 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const admin = createAdminClient();
  const { error } = await admin.from("company_redaction_settings").insert({ company_id: ctx.companyId, health_details: body.healthDetails, set_by: ctx.userId });
  if (error) {
    console.error(`[redaction] write failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save. Nothing changed." }, { status: 500 });
  }
  forgetRedactionSetting(ctx.companyId);
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "redaction.health_set", objectType: "company", objectId: ctx.companyId, meta: { healthDetails: body.healthDetails } });
  return NextResponse.json({ ok: true });
}
