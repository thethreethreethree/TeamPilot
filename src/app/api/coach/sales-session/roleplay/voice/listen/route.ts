import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { transcribeSpeech } from "@/lib/care/voice/elevenlabs";
import { VOICE_ENGINE_LISTEN, voicePracticeAllowance, voiceRefusal } from "@/lib/coach/v5/voicePractice";

/**
 * POST /api/coach/sales-session/roleplay/voice/listen — voice practice (0538, D9): the rep's spoken line, as text.
 * Body: the recorded audio (audio/webm, audio/mp4, ...). → { text }. The text then goes through the ordinary role-play
 * turn, so a voice practice is reviewed and scored exactly as a typed one. The audio is not kept.
 *
 * The company's monthly minutes are checked first (voicePractice.ts, consumed as a verdict), and the seconds heard are
 * written to the AI usage ledger under roleplay_voice_stt — the same rows the cap is counted from.
 */
const MAX_BYTES = 2 * 1024 * 1024; // ~2 minutes of compressed speech: one line, never a whole call.

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "roleplay-voice-listen", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

  const refusal = voiceRefusal(await voicePracticeAllowance(ctx.companyId));
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

  const mimeType = req.headers.get("content-type") ?? "audio/webm";
  if (!mimeType.startsWith("audio/")) return NextResponse.json({ error: "Expected recorded audio." }, { status: 415 });
  let audio: Buffer;
  try {
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength === 0) return NextResponse.json({ error: "Nothing was recorded. Hold the button while you speak." }, { status: 400 });
    if (bytes.byteLength > MAX_BYTES) return NextResponse.json({ error: "That line is too long. Say it in under two minutes." }, { status: 413 });
    audio = Buffer.from(bytes);
  } catch {
    return NextResponse.json({ error: "Couldn't read the recording." }, { status: 400 });
  }

  let text: string;
  try {
    text = await transcribeSpeech({ audio, mimeType, meter: { engine: VOICE_ENGINE_LISTEN, companyId: ctx.companyId } });
  } catch (e) {
    console.error(`[roleplay-voice] transcription failed company=${ctx.companyId}:`, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't hear that right now. Try again, or type your line." }, { status: 502 });
  }
  if (!text.trim()) return NextResponse.json({ error: "Couldn't make out what you said. Try again, or type your line." }, { status: 422 });
  return NextResponse.json({ text: text.trim() });
}
