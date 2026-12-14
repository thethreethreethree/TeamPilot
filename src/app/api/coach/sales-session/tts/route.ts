import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { synthesizeSpeechStream } from "@/lib/care/voice/elevenlabs";
import { meteredSpeech, TTS_FORMAT } from "@/lib/care/voice/meterSpeech";

/**
 * POST /api/coach/sales-session/tts (Live Sales Coach S1b)
 *
 * Voices a live cue privately to the AGENT. Reuses the same ElevenLabs
 * flash TTS as Jeff (synthesizeSpeechStream), but authed for the
 * logged-in agent — NOT /api/care/tts, which requires a customer
 * x-care-session token and so returned 401 to the dashboard
 * (root cause of "no cue audio", 2026-06-27).
 */

const Body = z.object({
  text: z.string().min(1).max(2000),
  // Optional preview override (Settings voice picker): synthesize a sample
  // in a specific voice before saving it. When absent, the tenant's
  // configured Sales Coach voice is resolved below.
  voiceId: z.string().max(64).optional(),
});

// LLM route: allow a longer LLM/stream budget than Vercel's short default (class-swept
// 2026-07-09 — 50e4ba1 declared maxDuration on finalize/summarize only; this closes the class).
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "sales-coach-tts",
    windowMs: 60_000,
    max: 60,
  });
  if (limited) return limited;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  // Voice precedence: an explicit preview override wins; else the
  // tenant's DEDICATED Sales Coach voice; else the C.A.R.E voice it
  // follows by default; else the deployment default (NULL → default in
  // synthesizeSpeechStream). Decoupled from Jeff once a dedicated voice
  // is set (migration 0075).
  // Read once: the voice below and the usage meter both need it (review 2026-12-15).
  const companyId = await getCurrentCompanyId();
  let voiceId: string | null = body.voiceId ?? null;
  if (!voiceId) {
    if (companyId) {
      const admin = createAdminClient();
      const { data: tenant } = await admin
        .from("care_tenant_config")
        .select("sales_coach_voice_id, voice_id")
        .eq("company_id", companyId)
        .maybeSingle();
      voiceId =
        (tenant?.sales_coach_voice_id as string | null) ??
        (tenant?.voice_id as string | null) ??
        null;
    }
  }

  let stream: ReadableStream<Uint8Array>;
  try {
    stream = await synthesizeSpeechStream({ text: body.text, voiceId, outputFormat: TTS_FORMAT });
  } catch (e) {
    console.error("[coach/tts] synthesis failed:", e);
    // Rep-facing — plain English, not "TTS synthesis" jargon.
    return NextResponse.json(
      { error: "Couldn't play the coach's voice right now — please try again." },
      { status: 502 }
    );
  }

  // Metered on the company's AI usage (review 2026-12-15): spoken cues used to leave no row.
  return new NextResponse(meteredSpeech(stream, { engine: "live_sales_cue_voice", companyId }), {
    status: 200,
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
  });
}
