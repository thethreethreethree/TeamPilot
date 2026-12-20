import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { encodeClientState, readDialTicket, telnyxApi, telnyxConfig } from "@/lib/telephony/telnyx";
import { createAdminClient } from "@/lib/supabase/admin";
import { claimDialStep, type ClaimResult } from "@/lib/telephony/dialClaims";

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
  if (!cfg.ok) return NextResponse.json({ error: "Calling from EloState isn't set up yet." }, { status: 503 });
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
  // Rings once (0554): a ticket sent again within its ten minutes would otherwise ring — and bill — a second leg.
  let claim: ClaimResult;
  try {
    claim = await claimDialStep(createAdminClient(), { sessionId: t.sessionId, companyId: ctx.companyId, step: "ring" });
  } catch (e) {
    console.error(`[telnyx/call/ring] claim failed for call ${t.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't start ringing. Press Call again." }, { status: 500 });
  }
  if (claim === "taken") return NextResponse.json({ error: "This call already rang. Press Call again for a new one." }, { status: 409 });
  const api = telnyxApi(cfg.config.apiKey);
  try {
    await api.dialRep({
      appId: cfg.config.callControlAppId,
      sipUsername: t.sipUsername,
      from: cfg.config.fromNumber,
      clientState: encodeClientState(t.sessionId, t.to),
    });
  } catch (e) {
    console.error(`[telnyx/call/ring] Telnyx refused to ring call ${t.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    // This call will never ring (the ring is claimed), so its one-call browser login is removed now rather than left
    // usable for two hours; only a saved recording removed it before.
    try {
      await api.deleteCallCredentials(t.sessionId);
    } catch (d) {
      console.error(`[telnyx/call/ring] removing the login for call ${t.sessionId} failed (it expires on its own): ${d instanceof Error ? d.message : String(d)}`);
    }
    return NextResponse.json({ error: "Telnyx couldn't ring you. Press Call again." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
