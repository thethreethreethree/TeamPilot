import { runBrainCall } from "@/lib/brain";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { parsePitchAnalysis, type PitchAnalysisResult } from "./analysisSchema";
import { momentsNote, numberedTranscript, parseFieldMoments, type FieldMoments, type MomentsNote, type PitchLine } from "./pitchLines";

/**
 * Per-pitch analysis (Macro Mode pipeline). Door-to-door rubric (founder spec 2026-08-19): the Today's-Metrics
 * Score Chart grades these five dimensions — objection / talk-listen / questions / tone / close (opener dropped).
 * The score schema is a flexible record, so pitches analyzed under the older v1 rubric (opener/objection/tone/
 * close) still validate; the Score Chart simply averages whichever of the five a period's pitches actually carry.
 * Output validated by the versioned pitchAnalysisSchema; a malformed response is retryable, never a silent write.
 */

// v2 (2026-08-19): rubric changed to the door-to-door five (dropped opener, added talk_listen + questions).
// v3 (2026-12-06, RSS Phase 25): numbered lines in; "moments" out (first question, pitch start, objections, close
// attempts) for the door session stats — same call, no extra AI read.
export const ANALYSIS_PROMPT_VERSION = "doorlog-analysis-v3";

/** The door-to-door rubric dimensions the Score Chart grades (founder spec 2026-08-19). */
export const RUBRIC_DIMENSIONS = ["objection", "talk_listen", "questions", "tone", "close"] as const;

function buildAnalysisSystemPrompt(): string {
  return `You are a sales coach reviewing a single door-to-door pitch transcript.

Grade the rep against these rubric dimensions (0-100 each):
- objection: how they handled pushback / hesitation at the door
- talk_listen: the talk-to-listen balance — did they let the prospect talk and respond to it, or monologue?
- questions: how well they asked questions to understand the prospect (discovery / qualifying), not just pitch
- tone: warmth, confidence, pacing
- close: how they asked for the next step

Return STRICT JSON:
{
  "summary": "2-3 sentences on what happened in this pitch, grounded in the transcript",
  "strengths": ["specific things they did well, tied to moments in the transcript"],
  "improvements": ["growth opportunities, framed as a concrete practiceable next step — never a verdict"],
  "scores": { "objection": 0-100, "talk_listen": 0-100, "questions": 0-100, "tone": 0-100, "close": 0-100 },
  "moments": {
    "rep_speaker": the letter of the speaker who is the REP (the salesperson at the door), or null if lines carry no letters,
    "first_question": line number where the REP first asks the prospect a real question (not "how are you"), or null,
    "pitch_start": line number where the rep starts presenting the offer itself, or null,
    "objections": [line numbers where the PROSPECT pushes back or hesitates — one per objection],
    "close_attempts": [line numbers where the REP asks for the sale or a firm next step — one per ask]
  }
}

The transcript lines are numbered. When a line starts with a letter in brackets ([A], [B]) that is the speaker, as
the recording told the voices apart: one of them is the rep. Use the letters as given; do not reassign a line to a
different speaker. If the lines carry no letters, the recording could not tell the voices apart. Use only line numbers
that appear. If you can't tell, use null or leave a list empty — never guess a line.

Tone law: kind, growth-oriented, specific. Do NOT fabricate moments not in the transcript. This is one pitch
of many — keep it focused; the macro patterns are summarized separately.` + CONVERSATION_IS_DATA;
}

/**
 * Analyze one pitch transcript. Returns null on suppression, empty text (token starvation — logged,
 * retryable), or malformed JSON (retryable) — never a silent partial write.
 *
 * `model` is the model that actually wrote it (LlmResult.model, e.g. "deepseek-v4-flash"). Added 2026-10-03:
 * the worker stored the literal "brain" instead, so all 100 production analyses say "brain" and none can be
 * traced to a model, across a provider that renamed its models on 2026-07-25 (CLAUDE.md §3.1, data as asset).
 */
export async function analyzePitch(args: {
  companyId: string;
  transcript: string;
  outcome: string;
  durationMs: number | null;
  /** The transcript as lines (timed lines with their speaker, or the text's sentences). The read numbers them from 1. */
  lines: readonly (string | Pick<PitchLine, "text" | "speaker">)[];
}): Promise<(PitchAnalysisResult & { model: string; moments: FieldMoments | null; momentsNote: MomentsNote }) | null> {
  const durationNote =
    args.durationMs != null ? ` (about ${Math.round(args.durationMs / 1000)}s)` : "";
  const r = await runBrainCall({ engine: "doorlog_analyze",
    companyId: args.companyId,
    basePrompt: buildAnalysisSystemPrompt(),
    messages: [
      {
        role: "user",
        content: `Outcome: ${args.outcome}${durationNote}\n\nTranscript (numbered lines):\n${args.lines.length ? numberedTranscript(args.lines) : args.transcript}\n\nAnalyze this pitch.`,
      },
    ],
    maxTokens: 1100,
    expectJson: true,
    // Day-1 coaching surface — exempt from the month-1 control window (matches salesReview/dissect).
    controlExempt: true,
  });
  if (r.suppressed) return null;
  if (!r.text || !r.text.trim()) {
    // eslint-disable-next-line no-console
    console.error(
      `[doorlog/analyze] LLM returned EMPTY text (model=${r.model}) — likely token starvation; retryable.`
    );
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(r.text);
  } catch {
    // eslint-disable-next-line no-console
    console.error(`[doorlog/analyze] JSON.parse failed (textLen=${r.text.length}) — retryable.`);
    return null;
  }
  const parsed = parsePitchAnalysis(raw); // null on schema mismatch → caller retries, never persists garbage
  // The moments are extra: a bad or missing "moments" drops only the stats, never the analysis.
  const rawMoments = (raw as { moments?: unknown } | null)?.moments;
  const moments = parsed ? parseFieldMoments(
        rawMoments,
        args.lines.map((l) => (typeof l === "string" ? {} : { speaker: l.speaker ?? null })),
      ) : null;
  return parsed ? { ...parsed, model: r.model, moments, momentsNote: momentsNote(rawMoments, moments) } : null;
}
