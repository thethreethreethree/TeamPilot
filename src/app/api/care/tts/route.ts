import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { getCareConversationByToken } from "@/lib/data/care";
import { createAdminClient } from "@/lib/supabase/admin";
import { synthesizeSpeechStream } from "@/lib/care/voice/elevenlabs";
import { meteredSpeech, TTS_FORMAT } from "@/lib/care/voice/meterSpeech";
import { getCareTenantConfigByCompanyId } from "@/lib/care/config";

/**
 * POST /api/care/tts
 *
 * Customer-side TTS endpoint. Converts Jeff's text reply into
 * audio so the customer hears it. Auth via the existing
 * x-care-session header — same session the widget uses for
 * /messages. Constitutional sources (consulted per §0.1):
 *   - §A16 — TTS is downstream of the LLM pipeline. The text
 *     was already produced by Jeff via the normal /messages
 *     flow; this endpoint just converts it to audio. Coach
 *     grades the text regardless of whether the customer heard
 *     it as voice.
 *   - §A14 — multi-state contract: 200 with audio bytes on
 *     success, 4xx/5xx on failure. The widget surfaces the
 *     error state explicitly per §A14 render-branch discipline.
 *   - §A4 — voice picker per-tenant deferred; we resolve via
 *     tenant config voice_id column (NULL → deployment default).
 *
 * Rate-limited because TTS calls cost real money. The limit is
 * generous enough for normal conversation but blocks runaway
 * usage.
 */

const Body = z.object({
  text: z.string().min(1).max(2000),
});

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "care-tts",
    windowMs: 60_000,
    max: 30,
  });
  if (limited) return limited;

  // Customer session auth — same shape as /messages.
  const token = req.headers.get("x-care-session");
  if (!token) {
    return NextResponse.json(
      { error: "Missing session token." },
      { status: 401 }
    );
  }
  const conversation = await getCareConversationByToken(token);
  if (!conversation) {
    return NextResponse.json(
      { error: "Conversation not found." },
      { status: 404 }
    );
  }

  // A paused tenant buys no more voice (review 2026-12-14), the same gate as /stt and /messages.
  const tenantCfg = conversation.companyId ? await getCareTenantConfigByCompanyId(conversation.companyId) : null;
  if (tenantCfg && !tenantCfg.active) {
    return NextResponse.json({ error: "Support is temporarily paused. We'll be back soon.", reason: "tenant_inactive" }, { status: 410 });
  }

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const admin = createAdminClient();
  // Only a reply this conversation's AI actually gave is spoken (outside C.A.R.E review 2026-12-14): the widget sends
  // the AI message's body verbatim (useVoiceMode: lastAi.body), so any other text — anyone with a session token
  // using the tenant's voice as a free text-to-speech service — is refused.
  const { data: said, error: saidErr } = await admin
    .from("support_messages")
    .select("id")
    .eq("conversation_id", conversation.id)
    .eq("author_type", "ai")
    .eq("body", body.text)
    .limit(1);
  if (saidErr) {
    console.error(`[care/tts] reply check failed conversation=${conversation.id}: ${saidErr.message}`);
    return NextResponse.json({ error: "Couldn't play the voice reply right now — please try again." }, { status: 503 });
  }
  if (!said || said.length === 0) {
    return NextResponse.json({ error: "Only the assistant's replies in this conversation can be played." }, { status: 400 });
  }

  // Resolve the tenant's voice preference. NULL → deployment
  // default (Antoni).
  const { data: tenant, error: voiceErr } = await admin
    .from("care_tenant_config")
    .select("voice_id")
    .eq("company_id", conversation.companyId)
    .maybeSingle();
  // A failed read plays the default voice; said in the log so a wrong voice can be traced (review 2026-12-14).
  if (voiceErr) console.error(`[care tts] voice setting unreadable company=${conversation.companyId}: ${voiceErr.message}; default voice`);
  const voiceId = (tenant?.voice_id as string | null) ?? null;

  // Synthesize as a stream. The /stream endpoint on ElevenLabs
  // starts sending bytes the moment the first syllable is
  // synthesized (~75ms with flash). We pipe the body straight
  // through to the client with no server-side buffering — the
  // client (useVoiceMode.speakReply) decodes progressively via
  // MediaSource so playback starts at first byte rather than
  // waiting for the full reply to download.
  let stream: ReadableStream<Uint8Array>;
  try {
    stream = await synthesizeSpeechStream({ text: body.text, voiceId, outputFormat: TTS_FORMAT });
  } catch (e) {
    console.error("[care/tts] synthesis failed:", e);
    // Customer-facing (C.A.R.E widget voice reply) — plain English, not "TTS" dev jargon. The customer
    // still has the text reply; the voice is supplementary. Server log keeps the real cause (shared key/quota).
    return NextResponse.json(
      { error: "Couldn't play the voice reply right now — please try again." },
      { status: 502 }
    );
  }

  // Metered on the tenant's AI usage (review 2026-12-15): Care voice replies used to leave no row.
  return new NextResponse(meteredSpeech(stream, { engine: "care_voice_reply", companyId: conversation.companyId ?? null }), {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
      // No Content-Length — this is chunked. Browsers handle it
      // fine; some intermediaries get confused if both are set.
    },
  });
}
