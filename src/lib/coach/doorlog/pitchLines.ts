/**
 * Door session stats (RSS Phase 25, 2026-12-06; Gong ledger F10.14 "field-session stats": time to first question,
 * time to pitch, objection count, ask-for-the-close count). Pure: no AI, no database.
 *
 * A door pitch is one phone mic. Scribe returns each word with its start and end time and (diarized) which speaker said
 * it; this file groups the words into numbered lines with times and a speaker, the per-pitch analysis names lines (where
 * the rep first asked the prospect a question, where the pitch itself started, objections, close attempts) and which
 * speaker is the rep, and the stats read the times of those lines. Honesty rules:
 *   - who said each line is carried from the recording (A39), never guessed line by line; the read only picks which
 *     speaker is the rep, once, and a moment on the wrong speaker's line is dropped (a question or close by the
 *     prospect, an objection by the rep);
 *   - a line's time is measured from the start of the recording, never from the knock (the app doesn't know when the
 *     door opened); the screen says so;
 *   - a line number the read gives that doesn't exist is dropped, never guessed; a pitch with no timed lines gets
 *     counts and no times;
 *   - lines are stored redacted (the same D15 / health rules as the transcript). If redacting line by line would keep
 *     anything that redacting the whole text removes (a number split across two lines), no lines are stored at all.
 */
import type { SttWord } from "@/lib/care/voice/elevenlabs";
import { computeInteractionStats, talkTimeLanes, type Segment } from "@/lib/coach/remote/stats";

/** `speaker`: Scribe's speaker id for the line (diarized), absent when the recording wasn't diarized. */
export type PitchLine = { startMs: number; endMs: number; text: string; speaker?: string | null };

/** A line ends after sentence punctuation, after a pause this long, or at this many words. */
export const LINE_PAUSE_MS = 1500;
export const LINE_MAX_WORDS = 40;
/** At most this many lines are kept (a 2-hour recording is not a door pitch). */
export const MAX_LINES = 400;
/** At most this many objection / close-attempt lines per pitch. */
export const MAX_MOMENTS = 20;

/** Scribe's words → timed lines. Audio events ("[laughs]") are left out of the text. Untimed words → []. Pure. */
export function linesFromWords(words: readonly SttWord[]): PitchLine[] {
  const out: PitchLine[] = [];
  let cur: { start: number; end: number; parts: string[]; n: number; speaker: string | null } | null = null;
  let lastEnd: number | null = null;
  const close = () => {
    if (cur) {
      const text = cur.parts.join("").replace(/\s+/g, " ").trim();
      if (text) out.push({ startMs: Math.round(cur.start * 1000), endMs: Math.round(cur.end * 1000), text, ...(cur.speaker ? { speaker: cur.speaker } : {}) });
    }
    cur = null;
  };
  for (const w of words) {
    if (w.type === "audio_event") continue;
    if (w.type === "spacing") {
      if (cur) cur.parts.push(" ");
      continue;
    }
    if (w.start === null || !w.text.trim()) continue;
    const end = w.end ?? w.start;
    const speaker = w.speaker ?? null;
    if (cur && lastEnd !== null && (w.start - lastEnd) * 1000 >= LINE_PAUSE_MS) close();
    if (cur && speaker !== cur.speaker) close(); // a new speaker starts a new line
    if (!cur) cur = { start: w.start, end, parts: [], n: 0, speaker };
    // Words are separated even when no spacing entry came between them (never glue two words into one).
    const prev = cur.parts[cur.parts.length - 1];
    if (prev !== undefined && !/\s$/.test(prev)) cur.parts.push(" ");
    cur.parts.push(w.text);
    cur.end = Math.max(cur.end, end);
    cur.n++;
    lastEnd = end;
    if (/[.?!]["')\]]?$/.test(w.text.trim()) || cur.n >= LINE_MAX_WORDS) close();
    if (out.length >= MAX_LINES) return out;
  }
  close();
  return out.slice(0, MAX_LINES);
}

/**
 * Redact each line with the transcript's own redaction. Null when line-by-line redaction would keep text that
 * whole-text redaction removes (the guard against a number split across lines). Pure given `redact`.
 */
export function redactLines(lines: readonly PitchLine[], redact: (text: string) => string): PitchLine[] | null {
  if (!lines.length) return [];
  const out = lines.map((l) => ({ ...l, text: redact(l.text) }));
  if (redact(lines.map((l) => l.text).join(" ")) !== out.map((l) => l.text).join(" ")) return null;
  return out;
}

/** Text with no timed lines → sentence lines (no times), so the read can still name lines and give counts. Pure. */
export function sentenceLines(text: string): string[] {
  return (text.match(/[^.?!]+[.?!]+["')\]]?|[^.?!]+$/g) ?? []).map((s) => s.trim()).filter(Boolean).slice(0, MAX_LINES);
}

/** Speaker ids → letters A, B, C… in order of first appearance; an empty map when no line has a speaker. Pure. */
export function speakerLetters(lines: readonly { speaker?: string | null }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const l of lines) if (l.speaker && !m.has(l.speaker)) m.set(l.speaker, String.fromCharCode(65 + Math.min(m.size, 25)));
  return m;
}

/** The transcript the analysis reads: one numbered line per row, from 1, with the speaker's letter when known. Pure. */
export function numberedTranscript(lines: readonly (string | { text: string; speaker?: string | null })[]): string {
  const objs = lines.map((l) => (typeof l === "string" ? { text: l } : l));
  const letters = speakerLetters(objs);
  return objs.map((l, i) => `${i + 1}. ${l.speaker && letters.has(l.speaker) ? `[${letters.get(l.speaker)}] ` : ""}${l.text}`).join("\n");
}

export type FieldMoments = {
  firstQuestion: number | null;
  pitchStart: number | null;
  objections: number[];
  closeAttempts: number[];
  /** The rep's speaker id, when the lines carry speakers and the read named a real one. */
  repSpeaker: string | null;
};

/**
 * The read's "moments", checked against the lines: 1-based line numbers in, 0-based indexes out. With speakers on the
 * lines and a valid rep_speaker letter, the speaker gate applies: the first question, the pitch and close attempts must
 * be the rep's lines, objections the other speaker's; anything else is dropped. `lines` may be a count (no speakers). Pure.
 */
export function parseFieldMoments(raw: unknown, lines: number | readonly { speaker?: string | null }[]): FieldMoments | null {
  const lineCount = typeof lines === "number" ? lines : lines.length;
  if (!raw || typeof raw !== "object" || lineCount <= 0) return null;
  const x = raw as Record<string, unknown>;
  const speakers = typeof lines === "number" ? [] : lines.map((l) => l.speaker ?? null);
  const letters = typeof lines === "number" ? new Map<string, string>() : speakerLetters(lines);
  const byLetter = new Map([...letters].map(([id, letter]) => [letter, id]));
  const rep = typeof x.rep_speaker === "string" ? byLetter.get(x.rep_speaker.trim().toUpperCase()) ?? null : null;
  const isRep = (i: number) => rep === null || speakers[i] === rep;
  const isOther = (i: number) => rep === null || (speakers[i] !== null && speakers[i] !== rep);
  const one = (v: unknown, ok: (i: number) => boolean): number | null =>
    Number.isInteger(v) && (v as number) >= 1 && (v as number) <= lineCount && ok((v as number) - 1) ? (v as number) - 1 : null;
  const many = (v: unknown, ok: (i: number) => boolean): number[] =>
    Array.isArray(v)
      ? [...new Set(v.map((e) => one(e, ok)).filter((n): n is number => n !== null))].sort((a, b) => a - b).slice(0, MAX_MOMENTS)
      : [];
  return {
    firstQuestion: one(x.first_question, isRep),
    pitchStart: one(x.pitch_start, isRep),
    objections: many(x.objections, isOther),
    closeAttempts: many(x.close_attempts, isRep),
    repSpeaker: rep,
  };
}

/**
 * How much of the read's "moments" survived the checks — counts and a rep verdict only, never text, so it can sit in
 * the event log. Lets an empty result say whether the model named nothing or the checks dropped what it named. Pure.
 */
export type MomentsNote = { rep: "named" | "none" | "unmatched"; given: number; kept: number; shape: "object" | "missing" };

export function momentsNote(raw: unknown, m: FieldMoments | null): MomentsNote {
  if (!raw || typeof raw !== "object") return { rep: "none", given: 0, kept: 0, shape: "missing" };
  const x = raw as Record<string, unknown>;
  const count = (v: unknown) => (Array.isArray(v) ? v.length : v === null || v === undefined ? 0 : 1);
  const given = count(x.first_question) + count(x.pitch_start) + count(x.objections) + count(x.close_attempts);
  const kept = m ? (m.firstQuestion !== null ? 1 : 0) + (m.pitchStart !== null ? 1 : 0) + m.objections.length + m.closeAttempts.length : 0;
  const rep = typeof x.rep_speaker !== "string" || !x.rep_speaker.trim() ? "none" : m?.repSpeaker ? "named" : "unmatched";
  return { rep, given, kept, shape: "object" };
}

/** What's stored on the analysis (pitch_analyses.field_stats, 0431). Times are ms from the recording's start. */
export type FieldStats = {
  v: 1;
  timed: boolean;
  /** The rep's speaker id when the lines were diarized and the read named the rep; null otherwise. */
  repSpeaker: string | null;
  firstQuestionMs: number | null;
  pitchStartMs: number | null;
  objections: number;
  closeAttempts: number;
  /** 0-based line indexes, for the transcript view. */
  lines: { firstQuestion: number | null; pitchStart: number | null; objections: number[]; closeAttempts: number[] };
  /**
   * The talk numbers (doorConversation) kept with the stats so a period's averages need no transcript reads. Absent on
   * stats written before 2026-12-06 and null when the read named no rep among the recording's speakers.
   */
  talk?: DoorTalk | null;
};

/** The stored subset of DoorConversation (no lanes). */
export type DoorTalk = { repShare: number | null; longestMonologueMs: number; longestStoryMs: number; patienceMs: number | null };

/**
 * Moments + the lines → the stored stats. `times` is null when the lines have no clock; when it is the timed lines
 * themselves (with speakers) and the read named the rep, the talk numbers are kept too. Pure.
 */
export function fieldStats(m: FieldMoments, times: readonly { startMs: number }[] | readonly PitchLine[] | null): FieldStats {
  const at = (i: number | null) => (i === null || !times ? null : times[i]?.startMs ?? null);
  const full = times && times.length && "endMs" in times[0]! ? (times as readonly PitchLine[]) : null;
  const c = full ? doorConversation(full, m.repSpeaker) : null;
  return {
    talk: c
      ? { repShare: c.talkRatioTime, longestMonologueMs: c.longestRepMonologueMs, longestStoryMs: c.longestCustomerStoryMs, patienceMs: c.patienceMs }
      : null,
    v: 1,
    timed: !!times,
    repSpeaker: m.repSpeaker,
    firstQuestionMs: at(m.firstQuestion),
    pitchStartMs: at(m.pitchStart),
    objections: m.objections.length,
    closeAttempts: m.closeAttempts.length,
    lines: { firstQuestion: m.firstQuestion, pitchStart: m.pitchStart, objections: m.objections, closeAttempts: m.closeAttempts },
  };
}

/** Read a stored field_stats value back; null for anything that isn't one (older analyses have none). Pure. */
export function readFieldStats(raw: unknown): FieldStats | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Partial<FieldStats>;
  if (x.v !== 1 || typeof x.objections !== "number" || typeof x.closeAttempts !== "number") return null;
  return x as FieldStats;
}

export type FieldAverages = {
  pitches: number;
  avgFirstQuestionMs: number | null;
  firstQuestionFrom: number;
  avgPitchStartMs: number | null;
  pitchStartFrom: number;
  avgObjections: number | null;
  avgCloseAttempts: number | null;
  /** Share of pitches with at least one close attempt. */
  closeAskedShare: number | null;
  /** Talk averages over the pitches that have talk numbers (`talkFrom` of them); null when none do. */
  talk: (DoorTalk & { talkFrom: number }) | null;
};

/** Averages over a period's pitches; each time average says how many pitches it rests on. Pure. */
export function averageFieldStats(list: readonly FieldStats[]): FieldAverages {
  const n = list.length;
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const fq = list.map((s) => s.firstQuestionMs).filter((v): v is number => v !== null);
  const ps = list.map((s) => s.pitchStartMs).filter((v): v is number => v !== null);
  return {
    pitches: n,
    avgFirstQuestionMs: avg(fq),
    firstQuestionFrom: fq.length,
    avgPitchStartMs: avg(ps),
    pitchStartFrom: ps.length,
    avgObjections: n ? Math.round((list.reduce((a, s) => a + s.objections, 0) / n) * 10) / 10 : null,
    avgCloseAttempts: n ? Math.round((list.reduce((a, s) => a + s.closeAttempts, 0) / n) * 10) / 10 : null,
    closeAskedShare: n ? list.filter((s) => s.closeAttempts > 0).length / n : null,
    talk: averageTalk(list.map((s) => s.talk ?? null).filter((t): t is DoorTalk => t !== null)),
  };
}

function averageTalk(ts: DoorTalk[]): (DoorTalk & { talkFrom: number }) | null {
  if (!ts.length) return null;
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const nums = (f: (t: DoorTalk) => number | null) => ts.map(f).filter((v): v is number => typeof v === "number");
  const share = mean(nums((t) => t.repShare));
  const pat = mean(nums((t) => t.patienceMs));
  return {
    repShare: share === null ? null : Math.round(share * 1000) / 1000,
    longestMonologueMs: Math.round(mean(nums((t) => t.longestMonologueMs)) ?? 0),
    longestStoryMs: Math.round(mean(nums((t) => t.longestStoryMs)) ?? 0),
    patienceMs: pat === null ? null : Math.round(pat),
    talkFrom: ts.length,
  };
}

/** m:ss for a ms offset. Pure. */
export function mmss(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Door conversation stats (2026-12-06; Gong F9.3 talk-time bar, F10.1 talk ratio by time, F10.2 longest monologue,
 * F10.3 longest customer story, F10.5 patience). The SAME definitions remote calls use (remote/stats.ts), run on the
 * door pitch's timed lines. Only when the lines carry speakers AND the read named the rep (A39: who spoke is data from
 * the recording; without a known rep, "rep" and "customer" cannot be told apart, so no numbers rather than guessed
 * ones). A line's time is its words' first start to last end, so pauses count for nobody. Questions per hour and
 * interactivity are left out: both average over an hour or 5-minute windows, which a 1-3 minute door pitch can't fill
 * (the door stats count questions and closes directly). Pure.
 */
export type DoorConversation = {
  talkRatioTime: number | null;
  longestRepMonologueMs: number;
  longestCustomerStoryMs: number;
  patienceMs: number | null;
  lanes: { rep: [number, number][]; customer: [number, number][] };
  totalMs: number;
};

export function doorConversation(lines: readonly PitchLine[] | null, repSpeaker: string | null): DoorConversation | null {
  if (!lines?.length || !repSpeaker || !lines.some((l) => l.speaker === repSpeaker)) return null;
  const segments: Segment[] = lines
    .filter((l) => l.speaker && l.endMs > l.startMs)
    .map((l) => ({ speaker: l.speaker === repSpeaker ? "rep" : "customer", startMs: l.startMs, endMs: l.endMs, text: l.text }));
  if (!segments.length) return null;
  const s = computeInteractionStats(segments);
  const lanes = talkTimeLanes(segments);
  return {
    talkRatioTime: s.talkRatioTime,
    longestRepMonologueMs: s.longestRepMonologueMs,
    longestCustomerStoryMs: s.longestCustomerStoryMs,
    patienceMs: s.patienceMs,
    lanes: { rep: lanes.rep, customer: lanes.customer },
    totalMs: Math.max(...segments.map((x) => x.endMs)),
  };
}
