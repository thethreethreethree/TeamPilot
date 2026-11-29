import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { recordAudit } from "@/lib/audit/recordAudit";
import { companyVisibility, SCORECARDS, SCORE_VISIBILITIES } from "@/lib/coach/pitchScore/scoreVisibility";

/**
 * /api/coach/sales-session/score-visibility — who sees each scorecard's results (RSS Phase 11, 0401; Gong F15.12).
 *   GET → { settings: { door, remote }, canEdit } — anyone in the company (the score panel's badge reads it).
 *   POST { scorecard, visibility } — a company admin only; appends a row (the latest is in force) and audits it.
 * Service role after the explicit check, pinned to the caller's company.
 */
const Body = z.object({ scorecard: z.enum(SCORECARDS), visibility: z.enum(SCORE_VISIBILITIES) });

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "score-visibility-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  try {
    const settings = await companyVisibility(createAdminClient(), ctx.companyId);
    return NextResponse.json({ settings, canEdit: ctx.isAdmin });
  } catch (e) {
    console.error(`[score-visibility] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : e}`);
    return NextResponse.json({ error: "Couldn't load who sees scores." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "score-visibility-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can change who sees scores." }, { status: 403 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const admin = createAdminClient();
  const { error } = await admin.from("score_visibility_settings").insert({ company_id: ctx.companyId, scorecard: body.scorecard, visibility: body.visibility, set_by: ctx.userId });
  if (error) {
    console.error(`[score-visibility] write failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save. Nothing changed." }, { status: 500 });
  }
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "score.visibility_set", objectType: "scorecard", objectId: body.scorecard, meta: { visibility: body.visibility } });
  return NextResponse.json({ ok: true });
}
