import { NextRequest, NextResponse, after } from "next/server";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { setSessionStatus } from "@/lib/data/salesCoach";
import { recoverSessionTranscript } from "@/lib/coach/v5/transcriptRecovery";
import { ASSETS_BUCKET, buildStoragePath, recordingMaxBytes, uploadAssetBytes } from "@/lib/storage/assets";
import { claimDialStep, type ClaimResult } from "@/lib/telephony/dialClaims";
import { encodeClientState, parseCallAnswered, parseRecordingSaved, telnyxApi, telnyxConfig, verifyTelnyxWebhook } from "@/lib/telephony/telnyx";
import { isAudioRemovedRefusal } from "@/lib/coach/v5/audioRemovedMark";

/**
 * POST /api/telephony/telnyx/webhook — Telnyx call events for Dial from EloState (D13, founder picker 2026-12-18;
 * docs/dialer/TELNYX-DIALER-PLAN.md).
 *
 * `call.answered` on the rep's leg (its client_state names the customer's number) connects the rep to the customer
 * (transfer, the new leg carrying our call id only, so its own answer does nothing).
 *
 * `call.recording.saved`: the recording of one of our calls (our call id rides in `client_state`)
 * is copied into storage AT ONCE, because Telnyx's link lives ten minutes, and stamped on the phone call. The call is
 * ended and its transcript is read from the saved audio by the existing recovery path, so the rep uploads nothing.
 *
 * Signed or refused: an event without a valid Ed25519 signature is a 401 and changes nothing. With no public key set,
 * every event is a 503 that names the missing setting, so an unconfigured dialer says so instead of dropping calls.
 * A repeat of the same event (Telnyx retries) finds the audio already stamped and answers 200.
 */
export const maxDuration = 60;

const ok = (body: Record<string, unknown> = { ok: true }) => NextResponse.json(body);

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "telnyx-webhook", windowMs: 60_000, max: 600 });
  if (limited) return limited;
  const publicKey = (process.env.TELNYX_PUBLIC_KEY ?? "").trim();
  if (!publicKey) {
    console.error("[telnyx/webhook] TELNYX_PUBLIC_KEY is not set: refusing every event until it is (docs/dialer/TELNYX-DIALER-PLAN.md)");
    return NextResponse.json({ error: "The dialer is not set up yet." }, { status: 503 });
  }
  const rawBody = await req.text();
  const check = verifyTelnyxWebhook({
    rawBody,
    signature: req.headers.get("telnyx-signature-ed25519"),
    timestamp: req.headers.get("telnyx-timestamp"),
    publicKey,
  });
  if (!check.ok) {
    console.warn(`[telnyx/webhook] refused: ${check.reason}`);
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  }
  const answered = parseCallAnswered(body);
  if (answered?.to) {
    const cfg = telnyxConfig();
    if (!cfg.ok) return NextResponse.json({ error: "The dialer is not set up yet." }, { status: 503 });
    // Connects once (0554): Telnyx sends an event again after a slow answer, and each connect is a billed leg. The call
    // id comes from the signed event; its company is read so the claim is pinned to it.
    const admin = createAdminClient();
    const { data: call, error: cErr } = await admin.from("coaching_sessions").select("company_id, context").eq("id", answered.sessionId).maybeSingle();
    if (cErr) return NextResponse.json({ error: "Couldn't read the call." }, { status: 500 });
    if (!call || call.context !== "phone") return ok({ ok: true, ignored: true });
    let claim: ClaimResult;
    try {
      claim = await claimDialStep(admin, { sessionId: answered.sessionId, companyId: String(call.company_id), step: "connect" });
    } catch (e) {
      console.error(`[telnyx/webhook] connect claim failed for call ${answered.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't claim the connect." }, { status: 500 });
    }
    if (claim === "taken") return ok({ ok: true, duplicate: true });
    const api = telnyxApi(cfg.config.apiKey);
    try {
      await api.transfer(answered.callControlId, {
        to: answered.to,
        from: cfg.config.fromNumber,
        clientState: encodeClientState(answered.sessionId),
      });
    } catch (e) {
      // The customer couldn't be connected (a refused or unreachable number, a blocked country). Retrying would not
      // help and the connect is claimed, so hang up the rep's leg: their panel sees the call end instead of sitting on
      // a silent line that would be recorded and scored (review 2026-12-20). Telnyx is told 200 so it stops resending.
      console.error(`[telnyx/webhook] connecting call ${answered.sessionId} failed: ${e instanceof Error ? e.message : String(e)}`);
      try {
        await api.hangup(answered.callControlId);
      } catch (h) {
        console.error(`[telnyx/webhook] hanging up call ${answered.sessionId} after a failed connect failed: ${h instanceof Error ? h.message : String(h)}`);
      }
      return ok({ ok: true, connected: false });
    }
    return ok({ ok: true, connected: true });
  }
  const rec = parseRecordingSaved(body);
  if (!rec) return ok({ ok: true, ignored: true });

  const admin = createAdminClient();
  const { data: session, error: sErr } = await admin
    .from("coaching_sessions")
    .select("id, company_id, agent_id, context, status, audio_asset_url")
    .eq("id", rec.sessionId)
    .maybeSingle();
  // A failed read is not a missing call: 500 so Telnyx sends it again while the link still works.
  if (sErr) {
    console.error(`[telnyx/webhook] call read failed: ${sErr.message}`);
    return NextResponse.json({ error: "Couldn't read the call." }, { status: 500 });
  }
  // Only a phone call this dialer made can take a dialer recording.
  if (!session || session.context !== "phone") return ok({ ok: true, ignored: true });
  // The call is over once Telnyx has saved its recording, whether or not our copy below succeeds: its browser login is
  // removed now rather than left usable until it expires. Before the exits below (supervisor 2026-12-21): a failed
  // download or save used to return first and leave the login in place. A repeat delivery finds nothing to remove.
  after(async () => {
    const cfg = telnyxConfig();
    if (!cfg.ok) return;
    try {
      await telnyxApi(cfg.config.apiKey).deleteCallCredentials(rec.sessionId);
    } catch (e) {
      console.error(`[telnyx/webhook] removing the login for call ${rec.sessionId} failed (it expires on its own): ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  if (session.audio_asset_url) return ok({ ok: true, duplicate: true });

  const companyId = String(session.company_id);
  const max = recordingMaxBytes("phone");
  let bytes: ArrayBuffer;
  try {
    const res = await fetch(rec.mp3Url, { signal: AbortSignal.timeout(40_000) });
    if (!res.ok) throw new Error(`download ${res.status}`);
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > max) throw new Error(`too large: ${declared} bytes`);
    bytes = await res.arrayBuffer();
    if (bytes.byteLength === 0) throw new Error("empty recording");
    if (bytes.byteLength > max) throw new Error(`too large: ${bytes.byteLength} bytes`);
  } catch (e) {
    console.error(`[telnyx/webhook] recording download failed for call ${rec.sessionId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't fetch the recording." }, { status: 502 });
  }

  const storagePath = buildStoragePath({ companyId, fileId: randomUUID(), originalFilename: "telnyx-call.mp3" });
  const up = await uploadAssetBytes({ storagePath, bytes, contentType: "audio/mpeg" });
  if (!up.ok) {
    console.error(`[telnyx/webhook] recording save failed for call ${rec.sessionId}: ${up.error ?? "unknown"}`);
    return NextResponse.json({ error: "Couldn't save the recording." }, { status: 500 });
  }
  // Stamped only while still empty, so two deliveries racing can't both claim the call. The loser's copy is left for
  // the unreferenced-upload sweep.
  const patch: Record<string, unknown> = { audio_asset_url: `${ASSETS_BUCKET}/${storagePath}` };
  if (rec.durationS !== null) patch.audio_duration_seconds = rec.durationS;
  if (rec.startedAt) patch.audio_started_at = rec.startedAt;
  if (rec.endedAt) patch.ended_at = rec.endedAt;
  const { data: stamped, error: uErr } = await admin
    .from("coaching_sessions")
    .update(patch)
    .eq("id", rec.sessionId)
    .eq("company_id", companyId)
    .is("audio_asset_url", null)
    .select("id");
  if (uErr) {
    // The call's recording was deleted or erased (0612, supervisor round 67): the file just saved is removed, and Telnyx
    // is told yes so it does not send it again.
    if (isAudioRemovedRefusal(uErr)) {
      const { error: rmErr } = await admin.storage.from(ASSETS_BUCKET).remove([storagePath]);
      if (rmErr) console.error(`[telnyx/webhook] refused recording not removed for ${rec.sessionId}: ${rmErr.message}`);
      return ok({ ok: true, removed: true });
    }
    console.error(`[telnyx/webhook] call update failed for ${rec.sessionId}: ${uErr.message}`);
    return NextResponse.json({ error: "Couldn't save the recording." }, { status: 500 });
  }
  if (!(stamped ?? []).length) return ok({ ok: true, duplicate: true });

  const agentId = String(session.agent_id ?? "");
  if (session.status === "active") {
    const ended = await setSessionStatus({ sessionId: rec.sessionId, status: "ended", actorId: agentId || null });
    // The recording is saved either way, so Telnyx is still told yes; the stale-call job ends the call later. Said here
    // so a call left "active" has a reason in the log.
    if (!ended) console.error(`[telnyx/webhook] recording saved but call ${rec.sessionId} could not be marked ended`);
  }
  // The words, read from the saved audio by the path that already serves every recording that arrives without a
  // transcript. If it fails here, the recover-transcripts cron picks the call up.
  after(async () => {
    try {
      const r = await recoverSessionTranscript({ sessionId: rec.sessionId, companyId, actorId: agentId, db: admin });
      if (r.status === "failed") console.error(`[telnyx/webhook] transcript for ${rec.sessionId} not read yet: ${r.error}`);
    } catch (e) {
      console.error(`[telnyx/webhook] transcript for ${rec.sessionId} not read yet: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  return ok({ ok: true, saved: true });
}
