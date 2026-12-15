import { NextRequest, NextResponse } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { pitchFailureMessage } from "@/lib/coach/doorlog/pitchFailureMessage";
import { doorConversation, readFieldStats, type PitchLine } from "@/lib/coach/doorlog/pitchLines";
import { signAssetUrl } from "@/lib/storage/assets";

/** How long a door recording link works. Long enough to listen through a pitch; the page fetches a new one on reload. */
const AUDIO_LINK_SECONDS = 900;

/**
 * GET /api/coach/sales-session/report-card/[pitchId] — one pitch's detail for the Report Card drill-down:
 * transcript + per-pitch analysis (summary, strengths, improvements, scores). RLS-scoped (rep+manager,
 * Q4) — reading via the user client means a rep sees only their own; a manager sees the team's. Read-only.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ pitchId: string }> }
) {
  const sb = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pitchId } = await context.params;
  if (!isUuid(pitchId)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // RLS gates the pitch read to owner-or-manager; a non-null row proves access (mirrors the coach
  // sales-session readback discipline — no separate ownership check needed, RLS is the gate here).
  const { data: pitch, error: pitchErr } = await sb
    .from("pitches")
    .select("id, name, status, error, recorded_at, duration_ms, audio_path, door_knocks!inner(outcome)")
    .eq("id", pitchId)
    .maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered Not found.
  if (pitchErr) throw new Error(`[coach/sales-session/report-card/[pitchId]] read failed: ${pitchErr.message}`);
  if (!pitch) {
    return NextResponse.json({ error: "Pitch not found or not accessible." }, { status: 404 });
  }

  // The door player (2026-12-06). The row above came back through the caller's own access rules, so only the rep
  // or their managers reach this line; only then is the stored recording signed, for AUDIO_LINK_SECONDS. The
  // storage path itself is never returned. No recording (never uploaded, erased, or trimmed by retention) → null,
  // and the page shows no player rather than a dead one. Audio is not redacted (D15: transcripts only).
  const audioPath = (pitch.audio_path as string | null) ?? null;
  const [{ data: tr, error: trErr }, { data: an, error: anErr }, audioUrl] = await Promise.all([
    sb.from("pitch_transcripts").select("text, word_count, lines").eq("pitch_id", pitchId).maybeSingle(),
    sb
      .from("pitch_analyses")
      .select("summary, strengths, improvements, scores, field_stats")
      .eq("pitch_id", pitchId)
      .maybeSingle(),
    audioPath ? signAssetUrl({ storagePath: audioPath, expiresInSeconds: AUDIO_LINK_SECONDS }).catch(() => null) : null,
  ]);

  // A failed read is not "no transcript yet" / "not analysed yet" (review 2026-12-14): it showed a scored pitch bare.
  if (trErr || anErr) throw new Error(`[coach/sales-session/report-card/[pitchId]] read failed: ${(trErr ?? anErr)!.message}`);
  const lines = Array.isArray(tr?.lines) ? (tr.lines as PitchLine[]) : null;
  const fieldStats = readFieldStats(an?.field_stats);
  const knock = pitch.door_knocks as unknown as { outcome: string } | { outcome: string }[];
  return NextResponse.json({
    id: pitch.id as string,
    name: pitch.name as string,
    status: pitch.status as string,
    // Never the raw column: it holds exception text (provider names, raw JSON). See pitchFailureMessage.
    error: pitchFailureMessage(pitch.error as string | null),
    recordedAt: pitch.recorded_at as string,
    durationMs: (pitch.duration_ms as number | null) ?? null,
    outcome: (Array.isArray(knock) ? knock[0]?.outcome : knock?.outcome) ?? "unknown",
    transcript: (tr?.text as string | undefined) ?? null,
    audioUrl,
    // RSS Phase 25: timed lines (pitches transcribed from 2026-12-06) and the door session stats.
    lines,
    fieldStats,
    // Talk time, monologue, customer story, patience — remote's own definitions on the door lines; null unless the
    // read named the rep among the recording's speakers (computed here so the page renders, never derives).
    conversation: doorConversation(lines, fieldStats?.repSpeaker ?? null),
    analysis: an
      ? {
          summary: an.summary as string,
          strengths: (an.strengths as string[]) ?? [],
          improvements: (an.improvements as string[]) ?? [],
          scores: (an.scores as Record<string, number>) ?? {},
        }
      : null,
  });
}
