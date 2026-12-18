import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { encodeClientState, readDialTicket, telnyxApi, telnyxConfig } from "@/lib/telephony/telnyx";

/**
 * POST /api/telephony/telnyx/call/ring { ticket } — Dial from EloState, step two. The rep's browser is logged in; Telnyx
 * rings it, recording from the moment the rep answers (rep on channel A). The webhook then connects the customer
 * (call.answered → transfer) and saves the recording (call.recording.saved).
 *
 * The ticket from step one says which call, which login and which number, signed, for ten minutes; the call must still
 * be the caller's own, active, phone call. So a rep can't ring someone else's login or change the number after the check.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "telnyx-call-ring", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const cfg = telnyxConfig();
  if (!cfg.ok) return NextResponse.json({ error: "Calling from EloState isn't set up yet.", missing: cfg.missing }, { status: 503 });
  if (!cfg.config.companyIds.includes(ctx.companyId)) {
    return NextResponse.json({ error: "Calling from EloState isn't switched on for your company yet." }, { status: 403 });
  }
  const body = (await readJsonObject(req).catch(() => null)) as Record<string, unknown> | null;
  const t = readDialTicket(body?.ticket, cfg.config.apiKey);
  if (!t) return NextResponse.json({ error: "This call expired. Press Call again." }, { status: 400 });

  // Read as the caller: the database's own rules decide which calls they can see (their own always).
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: call, error } = await db
    .from("coaching_sessions")
    .select("id, agent_id, context, status")
    .eq("id", t.sessionId)
    .eq("company_id", ctx.companyId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Couldn't check the call. Try again." }, { status: 500 });
  if (!call || call.agent_id !== ctx.userId || call.context !== "phone" || call.status !== "active") {
    return NextResponse.json({ error: "This call isn't yours to ring, or it already ended." }, { status: 403 });
  }
  try {
    await telnyxApi(cfg.config.apiKey).dialRep({
      appId: cfg.config.callControlAppId,
      sipUsername: t.sipUsername,
      from: cfg.config.fromNumber,
      clientState: encodeClientState(t.sessionId, t.to),
    });
  } catch (e) {
    console.error(`[telnyx/call/ring] Telnyx refused to ring call ${t.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Telnyx couldn't ring you. Try again." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
