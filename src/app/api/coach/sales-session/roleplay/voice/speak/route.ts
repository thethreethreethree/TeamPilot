import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { synthesizeSpeechStream } from "@/lib/care/voice/elevenlabs";
import { isCuratedVoiceId } from "@/lib/care/voice/curated-client";
import { recordSttUsage } from "@/lib/llm/usageLedger";
import { SPEAK_BYTES_PER_SECOND, SPEAK_FORMAT, VOICE_ENGINE_SPEAK, voicePracticeAllowance, voiceRefusal } from "@/lib/coach/v5/voicePractice";

/**
 * POST /api/coach/sales-session/roleplay/voice/speak — voice practice (0538, D9): the prospect's reply, spoken.
 * Body: { text, voiceId? } (the reply the role-play turn already returned). → audio/mpeg.
 * voiceId (C-ENAB-15/21): the prospect's voice the rep chose, one of the curated voices; absent = the company's voice as
 * before. Same one call either way, so a chosen voice costs the same as the company voice.
 *
 * Checked against the company's monthly minutes first. The audio is asked for at a fixed bitrate (SPEAK_FORMAT) and
 * read whole before answering, so its length is measured from its bytes and written to the AI usage ledger under
 * roleplay_voice_tts — the rows the cap is counted from. A reply is a few sentences (the provider path caps it at 800
 * characters), so reading it whole costs little.
 */
const Body = z.object({ text: z.string().trim().min(1).max(2000), voiceId: z.string().trim().max(64).optional() });

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "roleplay-voice-speak", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  // Only the curated voices can be chosen: any other id is refused before the allowance read or any paid call.
  if (body.voiceId !== undefined && !isCuratedVoiceId(body.voiceId)) {
    return NextResponse.json({ error: "That voice isn't one of the practice voices. Pick one from the list." }, { status: 400 });
  }

  const refusal = voiceRefusal(await voicePracticeAllowance(ctx.companyId));
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

  // The voice the rep chose; else the company's Sales Coach voice, else the Care voice it follows, else the default (as
  // /tts). A failed read uses the default voice: the reply still plays, and the read is logged.
  let voiceId: string | null = body.voiceId ?? null;
  if (!voiceId) {
    const { data: tenant, error: tErr } = await createAdminClient()
      .from("care_tenant_config")
      .select("sales_coach_voice_id, voice_id")
      .eq("company_id", ctx.companyId)
      .maybeSingle();
    if (tErr) console.error(`[roleplay-voice] voice setting read failed company=${ctx.companyId}: ${tErr.message}`);
    voiceId = (tenant?.sales_coach_voice_id as string | null) ?? (tenant?.voice_id as string | null) ?? null;
  }

  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    const reader = (await synthesizeSpeechStream({ text: body.text, voiceId, outputFormat: SPEAK_FORMAT })).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      bytes += value.byteLength;
    }
  } catch (e) {
    console.error(`[roleplay-voice] speech failed company=${ctx.companyId}:`, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't voice the prospect right now. Their reply is shown as text." }, { status: 502 });
  }
  await recordSttUsage({ provider: "elevenlabs", model: "eleven_flash_v2_5", audioSeconds: bytes / SPEAK_BYTES_PER_SECOND, attribution: { engine: VOICE_ENGINE_SPEAK, companyId: ctx.companyId } });
  const audio = new Uint8Array(bytes);
  let at = 0;
  for (const c of chunks) {
    audio.set(c, at);
    at += c.byteLength;
  }
  return new NextResponse(audio, { status: 200, headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
}
