import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { CAP_MAX, CAP_MIN, NOT_APPLIED, parseCap, voicePracticeAllowance } from "@/lib/coach/v5/voicePractice";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * /api/coach/remote/settings/voice-practice — the company's voice practice minutes (0538; D9, founder picker 2026-12-15
 * "Build, capped").
 * GET — anyone in the company: { state, capMinutes, usedMinutes, setAt, canManage }. The role-play screen offers voice
 *       only on state "ok"; the admin panel shows the limit and this month's use. state "unknown" is a 500: a minutes
 *       figure that could not be read is never shown as none used.
 * PUT — company admins: { minutesPerMonth } or { off: true } appends a row (a change never overwrites, §3.1) and an
 *       audit row. Off is said explicitly, never inferred from a missing number.
 */
const MISSING = new Set(["PGRST205", "42P01"]);

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "voice-practice-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const a = await voicePracticeAllowance(ctx.companyId);
  if (a.state === "unknown") return NextResponse.json({ error: "Couldn't check this month's voice practice minutes." }, { status: 500 });
  return NextResponse.json({
    state: a.state,
    capMinutes: a.capMinutes,
    usedMinutes: Math.round((a.usedSeconds / 60) * 10) / 10,
    setAt: a.setAt,
    canManage: ctx.isAdmin,
    min: CAP_MIN,
    max: CAP_MAX,
    ...(a.notReady ? { notReady: a.notReady } : {}),
  });
}

export async function PUT(req: NextRequest) {
  const limited = rateLimit(req, { id: "voice-practice-write", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can set voice practice minutes." }, { status: 403 });
  let b: { minutesPerMonth?: unknown; off?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const off = b.off === true;
  const cap = off ? null : parseCap(b.minutesPerMonth);
  if (!off && cap === null) return NextResponse.json({ error: `Pick a whole number of minutes from ${CAP_MIN} to ${CAP_MAX.toLocaleString("en-US")}.` }, { status: 400 });

  const admin = createAdminClient();
  const { error } = await admin.from("company_voice_practice_settings").insert({ company_id: ctx.companyId, minutes_per_month: cap, set_by: ctx.userId });
  if (error) {
    if (MISSING.has(String(error.code))) return NextResponse.json({ error: NOT_APPLIED }, { status: 503 });
    console.error(`[voice-practice] write failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save the voice practice minutes." }, { status: 500 });
  }
  await recordAudit(admin, {
    companyId: ctx.companyId,
    actorId: ctx.userId,
    action: "voice_practice.set",
    objectType: "company",
    objectId: ctx.companyId,
    meta: off ? { off: true } : { minutesPerMonth: cap },
  });
  return NextResponse.json({ capMinutes: cap, state: off ? "off" : "saved" });
}
