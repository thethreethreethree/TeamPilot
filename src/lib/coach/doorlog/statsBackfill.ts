import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { transcribeSpeechTimed, type SttWord } from "@/lib/care/voice/elevenlabs";
import { downloadAssetBytes } from "@/lib/storage/assets";
import { startsWithNewRecordingHeader, truncateAtSecondInitSegment } from "@/lib/coach/v5/stitchSessionAudio";
import { transcriptTextForStorage } from "@/lib/coach/remote/redact";
import { redactionForStorage } from "@/lib/coach/remote/redactionSettings";
import { transcriptHasSpeech } from "./speechPresence";
import { analyzePitch } from "./analyze";
import { linesFromWords, redactLines, fieldStats, type MomentsNote, type PitchLine } from "./pitchLines";

/**
 * Door stats backfill (2026-12-06, founder: yes to "stats only"). Pitches recorded before Phase 25 kept only their
 * transcript text, so the door stats, the talk lanes and the 30-day talk averages had nothing to show for them. This
 * re-transcribes a stored recording WITH speakers and runs the same door read, then writes ONLY:
 *   - pitch_transcripts.lines (timed, speaker-labelled, redacted exactly as the worker does), and
 *   - pitch_analyses.field_stats (the door stats and talk numbers).
 * Never touched: the stored transcript text, the scores, the summary, strengths, improvements, the pitch's status —
 * so no score or trend anyone has already seen moves. The new lines come from a fresh transcription and may word a
 * line slightly differently from the stored text; the page shows the lines (with times) when they exist.
 *
 * Skips (never guesses): no analysis row (the pitch never completed), stats already there, no stored recording, an
 * unplayable or speechless recording, lines that can't be stored safely (redaction guard), or a read that names no
 * moments. Service role: every write is scoped by pitch id AND company id.
 */
export type BackfillResult = { pitchId: string; done: boolean; reason: string; note?: MomentsNote };

export async function backfillPitchStats(pitchId: string): Promise<BackfillResult> {
  const sb = createAdminClient();
  const skip = (reason: string): BackfillResult => ({ pitchId, done: false, reason });

  const { data: pitch, error: pitchErr } = await sb
    .from("pitches")
    .select("id, company_id, audio_path, duration_ms, door_knocks!inner(outcome)")
    .eq("id", pitchId)
    .maybeSingle();
  // A failed read throws (review 2026-12-14): a skip logs a result, which ends the pitch for good, and a failed transcript
  // read would have paid to transcribe the recording again. A throw is caught by the sweep without a result, so it retries.
  if (pitchErr) throw new Error(`pitch read failed: ${pitchErr.message}`);
  if (!pitch) return skip("no such pitch");
  const row = pitch;
  const companyId = pitch.company_id as string;
  if (!pitch.audio_path) return skip("no recording");

  const [{ data: tr, error: trErr }, { data: an, error: anErr }] = await Promise.all([
    sb.from("pitch_transcripts").select("text, lines").eq("pitch_id", pitchId).eq("company_id", companyId).maybeSingle(),
    sb.from("pitch_analyses").select("field_stats").eq("pitch_id", pitchId).eq("company_id", companyId).maybeSingle(),
  ]);
  if (trErr || anErr) throw new Error(`transcript or analysis read failed: ${(trErr ?? anErr)?.message}`);
  if (!an) return skip("never analyzed");
  if (Array.isArray(tr?.lines) && tr.lines.length && an.field_stats) return skip("already has stats");
  const kept = Array.isArray(tr?.lines) && tr.lines.length ? (tr.lines as PitchLine[]) : null;
  const lines = kept ?? (await freshLines());
  if (typeof lines === "string") return skip(lines);
  return readAndStore(lines, !kept);

  /** Re-transcribe with speakers → redacted timed lines, or the reason there are none. */
  async function freshLines(): Promise<PitchLine[] | string> {
  const dl = await downloadAssetBytes({ storagePath: row.audio_path as string });
  if (!dl.ok || !dl.bytes || dl.bytes.length === 0) return "recording not downloadable";
  if (!startsWithNewRecordingHeader(dl.bytes)) return "recording unplayable";

  const mimeType = dl.contentType ?? "audio/webm";
  const meter = { engine: "stt_doorlog", companyId };
  let text: string;
  let words: SttWord[];
  try {
    ({ text, words } = await transcribeSpeechTimed({ audio: dl.bytes, mimeType, meter, diarize: true }));
  } catch {
    // Same salvage as the worker: an old bad concat of two init segments — retry once with the first segment.
    const salvaged = truncateAtSecondInitSegment(dl.bytes);
    if (!salvaged) return "transcription rejected the recording";
    try {
      ({ text, words } = await transcribeSpeechTimed({ audio: salvaged, mimeType, meter, diarize: true }));
    } catch {
      return "transcription rejected the recording";
    }
  }
  if (!transcriptHasSpeech(text)) return "no speech";

  const policy = await redactionForStorage(sb, companyId);
  const out = redactLines(linesFromWords(words), (t) => transcriptTextForStorage(t, policy));
  return out?.length ? out : "lines not storable";
  }

  async function readAndStore(lines: PitchLine[], writeLines: boolean): Promise<BackfillResult> {

  const knock = row.door_knocks as unknown as { outcome: string } | { outcome: string }[];
  const outcome = (Array.isArray(knock) ? knock[0]?.outcome : knock?.outcome) ?? "unknown";
  const analysis = await analyzePitch({
    companyId,
    transcript: lines.map((l) => l.text).join(" "),
    outcome,
    durationMs: (row.duration_ms as number | null) ?? null,
    lines: lines.map((l) => ({ text: l.text, speaker: l.speaker ?? null })),
  });

  if (writeLines) {
    const { error: lineErr } = await sb.from("pitch_transcripts").update({ lines }).eq("pitch_id", pitchId).eq("company_id", companyId);
    if (lineErr) throw new Error(`lines write failed: ${lineErr.message}`);
  }
  const note = analysis?.momentsNote;
  if (!analysis?.moments) return { pitchId, done: false, reason: "lines stored; the read named no moments", note };

  const { error: statErr } = await sb
    .from("pitch_analyses")
    .update({ field_stats: fieldStats(analysis.moments, lines) })
    .eq("pitch_id", pitchId)
    .eq("company_id", companyId);
  if (statErr) throw new Error(`stats write failed: ${statErr.message}`);
  return { pitchId, done: true, reason: writeLines ? "lines + stats" : "stats (lines kept)", note };
  }
}

export const BACKFILL_EVENT_KIND = "doorlog.stats_backfill";
/** A pitch is tried at most this many times (a thrown error — an outage — earns one more try; a skip is final). */
export const BACKFILL_MAX_ATTEMPTS = 2;

type BackfillEvent = { subject: string; payload: { stage?: string } | null };

/**
 * Which pitches still need stats, given the analyses without stats and the backfill's own event log. A pitch is left
 * out once it has a result (done or skipped: final, so a skipped pitch never costs another transcription) or has used
 * its attempts. Pure.
 */
export function pitchesDueForBackfill(candidates: readonly string[], events: readonly BackfillEvent[], limit: number): string[] {
  const attempts = new Map<string, number>();
  const finished = new Set<string>();
  for (const e of events) {
    const id = e.subject.replace(/^pitch:/, "");
    if (e.payload?.stage === "result") finished.add(id);
    else attempts.set(id, (attempts.get(id) ?? 0) + 1);
  }
  return candidates.filter((id) => !finished.has(id) && (attempts.get(id) ?? 0) < BACKFILL_MAX_ATTEMPTS).slice(0, limit);
}

/**
 * Only analyses written before Phase 25 went live are the backfill's to fill: the worker gives every later pitch its
 * stats, and a later pitch the read found no moments in must not join the pool (it would never leave it, and enough of
 * them would fill the 200-row read and stall the sweep). Phase 25 committed 2026-12-05T21:48Z; no door pitch arrived
 * between 2026-11-04 and this cutoff, so none is left out.
 */
export const BACKFILL_BEFORE = "2026-12-06T00:00:00Z";

/** Candidates read per page, and the most pages one run walks (2000 pitches) before it stops for this minute. */
const BACKFILL_PAGE = 200;
const BACKFILL_MAX_PAGES = 10;

/** An attempt younger than this with no result means another run is still working. */
export const BACKFILL_RUN_WINDOW_MS = 5 * 60_000;

/**
 * Is another backfill run still working? The cron fires every minute and one run can take longer, so two runs could
 * otherwise pick the same pitch and pay for it twice. True when an attempt from the last BACKFILL_RUN_WINDOW_MS has no
 * result yet. Pure.
 */
export function backfillRunInProgress(
  recent: readonly { subject: string; payload: { stage?: string } | null; created_at: string }[],
  nowMs: number,
): boolean {
  const resulted = new Set(recent.filter((e) => e.payload?.stage === "result").map((e) => e.subject));
  return recent.some(
    (e) => e.payload?.stage === "attempt" && !resulted.has(e.subject) && nowMs - Date.parse(e.created_at) < BACKFILL_RUN_WINDOW_MS,
  );
}

/**
 * The sweep the pitch cron runs when no live pitch is waiting: up to `limit` old pitches per run, each attempt and
 * each result appended to the event log (§3.1), which is also what stops a pitch being paid for twice. Returns how
 * many got stats.
 */
export async function backfillDueStats(limit = 2): Promise<number> {
  const sb = createAdminClient();
  const since = new Date(Date.now() - BACKFILL_RUN_WINDOW_MS).toISOString();
  const { data: recent, error: recentErr } = await sb
    .from("events")
    .select("subject, payload, created_at")
    .eq("kind", BACKFILL_EVENT_KIND)
    .gte("created_at", since)
    .limit(100);
  if (recentErr || backfillRunInProgress((recent ?? []) as Parameters<typeof backfillRunInProgress>[0], Date.now())) return 0;
  // Cross-company by design: the cron serves every company; each pitch's writes are then scoped to its own company.
  // Walked in pitch_id order (review 2026-12-20): a pitch whose read ended without stats keeps field_stats null, so an
  // unordered first 200 could fill with finished pitches and stall the sweep for good. Each page of 200 is checked
  // against its own log, and the walk stops once `limit` are due or the pool ends.
  const cands: Array<{ pitch_id: string; company_id: string }> = [];
  const due: string[] = [];
  let after: string | null = null;
  for (let page = 0; page < BACKFILL_MAX_PAGES && due.length < limit; page++) {
    const base = sb
      .from("pitch_analyses")
      .select("pitch_id, company_id")
      .is("field_stats", null)
      .lt("created_at", BACKFILL_BEFORE);
    const { data: rows, error } = await (after ? base.gt("pitch_id", after) : base)
      .order("pitch_id", { ascending: true })
      .limit(BACKFILL_PAGE);
    if (error) {
      console.error(`[stats backfill] candidate read failed: ${error.message}`);
      return 0;
    }
    const pageRows = (rows ?? []) as Array<{ pitch_id: string; company_id: string }>;
    if (!pageRows.length) break;
    // The log for THESE candidates only: at most 200 pitches x 3 events (2 attempts + 1 result) = 600 rows, under the
    // 1000-row read cap, so no earlier attempt is missed and no pitch is paid for twice. A failed log read → do nothing.
    const { data: evs, error: evErr } = await sb
      .from("events")
      .select("subject, payload")
      .eq("kind", BACKFILL_EVENT_KIND)
      .in("subject", pageRows.map((c) => `pitch:${c.pitch_id}`))
      .limit(1000);
    if (evErr) return 0;
    cands.push(...pageRows);
    due.push(...pitchesDueForBackfill(pageRows.map((c) => c.pitch_id), (evs ?? []) as BackfillEvent[], limit - due.length));
    if (pageRows.length < BACKFILL_PAGE) break;
    after = pageRows[pageRows.length - 1]!.pitch_id;
  }
  if (!due.length) return 0;
  const company = new Map(cands.map((c) => [c.pitch_id as string, c.company_id as string]));
  let done = 0;
  for (const id of due) {
    const log = (payload: Record<string, unknown>) =>
      sb.from("events").insert({ company_id: company.get(id), actor: null, kind: BACKFILL_EVENT_KIND, subject: `pitch:${id}`, payload });
    // The attempt row IS the pay-once cap (pitchesDueForBackfill counts it). If it cannot be written, the paid call
    // must not run: an unrecorded attempt never counts, and a pitch whose read stays empty would be paid for on
    // every sweep (review 2026-12-14).
    const { error: attemptErr } = await log({ stage: "attempt" });
    if (attemptErr) {
      console.error(`[stats backfill] pitch ${id} skipped: attempt not recorded: ${attemptErr.message}`);
      continue;
    }
    try {
      const r = await backfillPitchStats(id);
      // The note is counts and a rep verdict only (no transcript text): it shows whether an empty read was the model
      // naming nothing or the checks dropping what it named.
      const { error: resultErr } = await log({ stage: "result", done: r.done, reason: r.reason, ...(r.note ? { note: r.note } : {}) });
      if (resultErr) console.error(`[stats backfill] pitch ${id} result not recorded: ${resultErr.message}`);
      if (r.done) done++;
    } catch (e) {
      console.error(`[stats backfill] pitch ${id} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return done;
}
