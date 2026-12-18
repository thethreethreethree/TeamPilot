import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { createSession, setSessionStatus } from "@/lib/data/salesCoach";
import { isE164, signDialTicket, telnyxApi, telnyxConfig } from "@/lib/telephony/telnyx";

/**
 * POST /api/telephony/telnyx/call { to, clientLabel? } — Dial from EloState, step one (D13, founder picker 2026-12-18;
 * docs/dialer/TELNYX-DIALER-PLAN.md).
 *
 * Makes the phone call record (the rep's own, context phone) and a Telnyx login that exists for this one call and expires
 * with it. Answers the browser's login token and a signed ticket; the browser logs in, then asks /call/ring to ring it.
 *
 * Calling costs money per minute, so it is off until the founder sets every TELNYX_* value AND lists the company in
 * TELNYX_COMPANY_IDS. Each refusal says which, never a silent no-op.
 */
const LOGIN_LIFETIME_S = 2 * 60 * 60;
const TICKET_LIFETIME_S = 10 * 60;

/**
 * GET — is Dial from EloState on for this rep's company? The Call panel asks before it shows itself, so a company without
 * the dialer sees nothing new rather than a button that fails. Answers only a yes or no, never which values are missing.
 */
export async function GET(req: NextRequest) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const cfg = telnyxConfig();
  return NextResponse.json({ enabled: cfg.ok && cfg.config.companyIds.includes(ctx.companyId) });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "telnyx-call-start", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const cfg = telnyxConfig();
  if (!cfg.ok) {
    console.error(`[telnyx/call] dialer not set up, missing: ${cfg.missing.join(", ")}`);
    return NextResponse.json({ error: "Calling from EloState isn't set up yet.", missing: cfg.missing }, { status: 503 });
  }
  if (!cfg.config.companyIds.includes(ctx.companyId)) {
    return NextResponse.json({ error: "Calling from EloState isn't switched on for your company yet." }, { status: 403 });
  }
  const body = (await readJsonObject(req).catch(() => null)) as Record<string, unknown> | null;
  const to = typeof body?.to === "string" ? body.to.replace(/[\s().-]/g, "") : "";
  if (!isE164(to)) return NextResponse.json({ error: "Enter the number with its country code, like +1 555 123 4567." }, { status: 400 });
  if (to === cfg.config.fromNumber) return NextResponse.json({ error: "That's EloState's own calling number." }, { status: 400 });
  const label = typeof body?.clientLabel === "string" && body.clientLabel.trim() ? body.clientLabel.trim().slice(0, 120) : to;

  const session = await createSession({ companyId: ctx.companyId, agentId: ctx.userId, context: "phone", clientLabel: label });
  if (!session) return NextResponse.json({ error: "Couldn't start the call. Try again." }, { status: 500 });

  const api = telnyxApi(cfg.config.apiKey);
  try {
    const nowS = Math.floor(Date.now() / 1000);
    const cred = await api.createCredential(cfg.config.credentialConnectionId, session.id, new Date((nowS + LOGIN_LIFETIME_S) * 1000).toISOString());
    const loginToken = await api.credentialToken(cred.id);
    const ticket = signDialTicket({ sessionId: session.id, sipUsername: cred.sipUsername, to, exp: nowS + TICKET_LIFETIME_S }, cfg.config.apiKey);
    return NextResponse.json({ sessionId: session.id, loginToken, ticket });
  } catch (e) {
    console.error(`[telnyx/call] Telnyx refused the login for call ${session.id}: ${e instanceof Error ? e.message : String(e)}`);
    // The call never rang: it ends now rather than sitting "active" with nothing in it.
    await setSessionStatus({ sessionId: session.id, status: "ended", actorId: ctx.userId });
    return NextResponse.json({ error: "Telnyx didn't accept the call. Try again in a minute." }, { status: 502 });
  }
}
