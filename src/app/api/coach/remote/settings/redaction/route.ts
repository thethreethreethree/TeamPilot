import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { recordAudit } from "@/lib/audit/recordAudit";
import { forgetRedactionSetting, healthRedactionOn, redactionTerms } from "@/lib/coach/remote/redactionSettings";
import { parseRedactionTerms } from "@/lib/coach/remote/redact";

/**
 * /api/coach/remote/settings/redaction — health-detail redaction for the company (RSS Phase 13, 0404; Gong F33.4).
 *   GET → { healthDetails, canEdit, termCount, terms? } — anyone in the company (reps see what their calls' transcripts
 *         lose); the custom terms themselves (0474) only to a company admin — the list can itself be what the company
 *         wants kept out of sight. A rep sees how many there are.
 *   POST { healthDetails } or { terms } — a company admin only; appends a row (the latest is in force) and audits it
 *         (for terms, how many — never the words). Applies to lines stored from now on.
 */
const Body = z.union([z.object({ healthDetails: z.boolean() }).strict(), z.object({ terms: z.union([z.array(z.string().max(200)).max(300), z.string().max(20_000)]) }).strict()]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "redaction-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const admin = createAdminClient();
    const [healthDetails, terms] = await Promise.all([healthRedactionOn(admin, ctx.companyId), redactionTerms(admin, ctx.companyId)]);
    return NextResponse.json({ healthDetails, canEdit: ctx.isAdmin, termCount: terms.length, ...(ctx.isAdmin ? { terms } : {}) });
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
  if ("terms" in body) {
    const parsed = parseRedactionTerms(body.terms);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { error } = await admin.from("company_redaction_terms").insert({ company_id: ctx.companyId, terms: parsed.terms, set_by: ctx.userId });
    if (error) {
      console.error(`[redaction] terms write failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save. Nothing changed." }, { status: 500 });
    }
    forgetRedactionSetting(ctx.companyId);
    await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "redaction.terms_set", objectType: "company", objectId: ctx.companyId, meta: { count: parsed.terms.length } });
    return NextResponse.json({ ok: true, terms: parsed.terms });
  }
  const { error } = await admin.from("company_redaction_settings").insert({ company_id: ctx.companyId, health_details: body.healthDetails, set_by: ctx.userId });
  if (error) {
    console.error(`[redaction] write failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save. Nothing changed." }, { status: 500 });
  }
  forgetRedactionSetting(ctx.companyId);
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "redaction.health_set", objectType: "company", objectId: ctx.companyId, meta: { healthDetails: body.healthDetails } });
  return NextResponse.json({ ok: true });
}
