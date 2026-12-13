import type { ScoreCategory } from "./summaryTypes";
import type { TranscriptSegment } from "@/lib/data/salesCoach";
import { turnWpm } from "./liveStress"; // one source for per-turn WPM (words / speaking-duration)

/**
 * Personal skill analytics (ELOSTATE spec p3, founder-confirmed 2026-07-15).
 *
 * The Standard Analytics tab is "all about the user — when they come home and want
 * to learn from their day." It replaces the 1515 ELO number and the team aggregate
 * with SIX per-skill scores out of 10, each with a short AI breakdown.
 *
 * This module is the PURE scoring core: it turns a set of past-session score cards
 * (from after_pitch_summaries) + transcript timing into six /10 skill scores. No IO,
 * no LLM, no React — so the scoring rules are unit-testable in isolation and the
 * two non-obvious mappings (talk/listen, speed) are visible and tunable in ONE place.
 *
 * FOUR skills are already graded /10 by the rubric and just get AVERAGED across
 * sessions: tone, objection, closing — plus questions, mapped from its rate.
 * TWO are not /10 today and are mapped here (founder-confirmed "balance-based"):
 *   - talk_listen: 10 at a balanced ~50/50 conversation, sliding DOWN as it skews.
 *     A rep who did 100% of the talking scores low — because the skill is listening,
 *     not volume. Peaks at healthy, never at "more".
 *   - speed: 10 inside a comfortable pace band, lower when too fast or too slow.
 *
 * §3.4: a skill with no data returns score=null ("not enough yet"), never 0 — a 0
 * reads as "you are terrible at this", which is a different and false claim from
 * "we haven't measured this yet". Speed in particular is null when the transcript
 * carries no timing, exactly as flagged: honest "not yet", never an invented number.
 *
 * The band CONSTANTS below are the founder's to tune — they are named and grouped
 * so a change is one edit, not a hunt.
 */

export type SkillKey =
  | "talk_listen"
  | "tone"
  | "speed"
  | "questions"
  | "objection"
  | "closing";

export type SkillScore = {
  key: SkillKey;
  label: string;
  /** 0–10, or null when there isn't enough data to score honestly (§3.4). */
  score: number | null;
  /** How many sessions fed this score — surfaced so the rep knows the weight. */
  sampleSize: number;
  /** A short, human read of the band — the deterministic fallback the AI
   *  breakdown can replace, and the thing shown if the LLM pass is unavailable. */
  read: string;
};

export const SKILL_LABELS: Record<SkillKey, string> = {
  talk_listen: "Talk / Listen",
  tone: "Tone",
  speed: "Speed of speech",
  questions: "Questions",
  objection: "Objection handling",
  closing: "Closing",
};

// ── Tunable bands (founder's to adjust) ──────────────────────────────────────
/** Talk/Listen: the ideal rep share of the conversation, and how many points are
 *  lost per percentage-point away from it. 50% ideal, 5 pts skew per point → a
 *  75/25 call scores 5/10, a 100/0 call scores 0/10. */
export const TALK_IDEAL_REP_SHARE = 50;
const TALK_PTS_PER_SKEW = 5;
/** Speed: the comfortable SPEAKING-tempo band (inclusive) scores a full 10; each
 *  10 wpm outside the band costs a point. ~130 wpm is unhurried, clear delivery. */
const SPEED_BAND_LOW = 110;
const SPEED_BAND_HIGH = 150;
const SPEED_WPM_PER_POINT = 10;
/** Per-turn WPMs outside this range are discarded before the median: below MIN the turn's
 *  duration is dominated by a pause (a long listen after the rep speaks would else read as
 *  "too slow"); above MAX is a timestamp glitch. Keeps the read to actual speaking tempo. */
const SPEED_PLAUSIBLE_MIN_WPM = 60;
const SPEED_PLAUSIBLE_MAX_WPM = 320;
/** Need at least this many clean timed turns for an honest median (§3.4) — a shorter session
 *  returns null ("not enough yet") rather than a one-turn fluke. */
const SPEED_MIN_TIMED_TURNS = 3;

function clamp10(n: number): number {
  return Math.max(0, Math.min(10, Math.round(n)));
}

/** Balance-based talk/listen: peaks at the ideal rep share, falls off symmetrically. */
export function talkListenScore(repSharePct: number): number {
  return clamp10(10 - (Math.abs(repSharePct - TALK_IDEAL_REP_SHARE) / TALK_PTS_PER_SKEW));
}

/** Pace score: full marks inside the band, a point off per SPEED_WPM_PER_POINT out. */
export function speedScore(wpm: number): number {
  if (wpm >= SPEED_BAND_LOW && wpm <= SPEED_BAND_HIGH) return 10;
  const dist = wpm < SPEED_BAND_LOW ? SPEED_BAND_LOW - wpm : wpm - SPEED_BAND_HIGH;
  return clamp10(10 - dist / SPEED_WPM_PER_POINT);
}

/**
 * The AGENT's SPEAKING TEMPO across a session — how fast the rep talks WHEN talking, not verbal
 * throughput. The prior version divided total agent words by the whole span from first to last agent
 * utterance, which folds in every customer turn and pause, so a rep who speaks at a normal pace but
 * listens well read as "too slow" (a §3.4 mislabel activated once timing capture landed, 9/2 meeting).
 *
 * Instead: estimate each agent turn's duration from the gap to the NEXT timed segment (any speaker),
 * turn it into a per-turn WPM (reusing turnWpm), keep only turns whose rate is PLAUSIBLE for real speech
 * (the filter discards pause-dominated turns and timestamp glitches), and take the MEDIAN — robust to the
 * remaining approximation. Approximate by construction (spoken_at is per-utterance-start, not word-level);
 * too few clean timed turns → null, never a one-turn fluke.
 */
export function agentWpm(segments: TranscriptSegment[]): number | null {
  const timed = segments.map((s) => ({
    speaker: s.speaker,
    text: s.text,
    t: s.spokenAt ? Date.parse(s.spokenAt) : NaN,
  }));
  const turns: Array<{ text: string; durationSec: number }> = [];
  for (let i = 0; i < timed.length; i++) {
    const cur = timed[i]!;
    if (cur.speaker !== "agent" || !Number.isFinite(cur.t)) continue;
    // The turn ends when the next TIMED segment (any speaker) starts.
    let end = NaN;
    for (let j = i + 1; j < timed.length; j++) {
      if (Number.isFinite(timed[j]!.t)) { end = timed[j]!.t; break; }
    }
    if (!Number.isFinite(end)) continue; // the last turn has no boundary — skip it
    turns.push({ text: cur.text, durationSec: (end - cur.t) / 1000 });
  }
  return medianSpeakingWpm(turns);
}

/**
 * The ONE speaking-tempo rule (§2.2), shared by the door-to-door pace skill (agentWpm) and the Online Sales call stats
 * (stats.ts repWpm, gap C-CI-64): a per-turn WPM (turnWpm), only turns whose rate is plausible for real speech (a pause
 * or a timestamp glitch is dropped), and the median — or null under SPEED_MIN_TIMED_TURNS clean turns.
 */
export function medianSpeakingWpm(turns: ReadonlyArray<{ text: string; durationSec: number }>): number | null {
  const wpms: number[] = [];
  for (const t of turns) {
    if (!(t.durationSec > 0)) continue;
    const wpm = turnWpm(t.text, t.durationSec);
    if (wpm !== null && wpm >= SPEED_PLAUSIBLE_MIN_WPM && wpm <= SPEED_PLAUSIBLE_MAX_WPM) wpms.push(wpm);
  }
  if (wpms.length < SPEED_MIN_TIMED_TURNS) return null;
  wpms.sort((a, b) => a - b);
  const mid = Math.floor(wpms.length / 2);
  return wpms.length % 2 ? wpms[mid]! : (wpms[mid - 1]! + wpms[mid]!) / 2;
}

/** Parse the rep share (0–100) from a talk_ratio category. Its `display` is
 *  "73 / 27"; fall back to `score` (rep tenths) if the display is malformed. */
function repShareFrom(cat: ScoreCategory): number | null {
  if (cat.caveat) return null; // one-sided call — not a real ratio (§3.4)
  const m = cat.display.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (m) return Number(m[1]);
  if (Number.isFinite(cat.score)) return cat.score * 10;
  return null;
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** Map a question-rate category (share of rep turns that ask a question) onto a
 *  /10 quality band: too few is the real failure; a healthy discovery rate scores
 *  high; question-heavy is fine but not perfect (you must also land value). */
function questionScoreFrom(cat: ScoreCategory): number | null {
  // display is "3 of 8" → pct
  const m = cat.display.match(/^(\d+)\s+of\s+(\d+)$/);
  if (!m || Number(m[2]) === 0) return null;
  const pct = (Number(m[1]) / Number(m[2])) * 100;
  if (pct < 15) return clamp10(3 + pct / 5); // 0%→3, ~15%→6
  if (pct <= 55) return clamp10(9); // healthy discovery
  return clamp10(7); // question-heavy: good, land your value too
}

function bandRead(key: SkillKey, score: number | null): string {
  if (score === null) return "Not enough sessions yet to score this.";
  if (score >= 8) return "Strong — keep doing this.";
  if (score >= 5) return "Solid, with room to sharpen.";
  return "The clearest thing to work on next.";
}

/**
 * Aggregate a rep's recent sessions into six skill scores. `perSession` is the
 * `scores` array from each stored after-pitch summary; `wpms` are the per-session
 * agent words-per-minute (null where a session had no timing). Both are matched by
 * position but used independently, so a missing one never blocks the others.
 */
export function aggregateSkills(
  perSession: ScoreCategory[][],
  wpms: (number | null)[]
): SkillScore[] {
  const pick = (key: string): ScoreCategory[] =>
    perSession
      .map((cats) => cats.find((c) => c.key === key))
      .filter((c): c is ScoreCategory => Boolean(c));

  // talk/listen — balance of each session's rep share, then averaged
  const talkShares = pick("talk_ratio")
    .map(repShareFrom)
    .filter((n): n is number => n !== null);
  const talkScore =
    talkShares.length > 0
      ? clamp10(avg(talkShares.map(talkListenScore)) as number)
      : null;

  // speed — average of the sessions that HAD timing
  const validWpms = wpms.filter((w): w is number => w !== null && Number.isFinite(w));
  const speedScoreVal =
    validWpms.length > 0 ? clamp10(avg(validWpms.map(speedScore)) as number) : null;

  // questions — band map per session, averaged
  const qScores = pick("question_rate")
    .map(questionScoreFrom)
    .filter((n): n is number => n !== null);
  const questionsScore = qScores.length > 0 ? clamp10(avg(qScores) as number) : null;

  // the true /10 graded skills — direct average
  const gradedAvg = (key: string): { score: number | null; n: number } => {
    const scores = pick(key).map((c) => c.score);
    return { score: scores.length ? clamp10(avg(scores) as number) : null, n: scores.length };
  };
  const tone = gradedAvg("tone");
  const objection = gradedAvg("objection");
  const closing = gradedAvg("close");

  const out: SkillScore[] = [
    { key: "talk_listen", label: SKILL_LABELS.talk_listen, score: talkScore, sampleSize: talkShares.length, read: bandRead("talk_listen", talkScore) },
    { key: "tone", label: SKILL_LABELS.tone, score: tone.score, sampleSize: tone.n, read: bandRead("tone", tone.score) },
    { key: "speed", label: SKILL_LABELS.speed, score: speedScoreVal, sampleSize: validWpms.length, read: bandRead("speed", speedScoreVal) },
    { key: "questions", label: SKILL_LABELS.questions, score: questionsScore, sampleSize: qScores.length, read: bandRead("questions", questionsScore) },
    { key: "objection", label: SKILL_LABELS.objection, score: objection.score, sampleSize: objection.n, read: bandRead("objection", objection.score) },
    { key: "closing", label: SKILL_LABELS.closing, score: closing.score, sampleSize: closing.n, read: bandRead("closing", closing.score) },
  ];
  return out;
}

// ── AI breakdown merge (pure, so the §3.4 honesty rule is unit-testable) ──────
export type SkillBreakdown = SkillScore & { breakdown: string };

/** Parse the breakdown LLM's `{ lines: [{label, line}] }` into a label→line map.
 *  Malformed / missing / non-string → empty map: degrade, never throw (§3.4). */
export function parseBreakdownLines(text: string): Map<string, string> {
  try {
    const raw = JSON.parse(text) as { lines?: { label?: string; line?: string }[] };
    if (!Array.isArray(raw.lines)) return new Map();
    return new Map(
      raw.lines
        .filter(
          (l) => typeof l?.label === "string" && typeof l?.line === "string" && l.line.trim()
        )
        .map((l) => [l.label as string, (l.line as string).trim()])
    );
  } catch {
    return new Map();
  }
}

/**
 * Attach a breakdown line to each skill. THE §3.4 / §A24 INVARIANT LIVES HERE: a
 * skill with NO score never receives an AI line — it keeps its honest deterministic
 * read ("not enough sessions yet"), because we do not manufacture an explanation for
 * a number that does not exist. A scored skill uses its AI line when present, else
 * the read. So a stray LLM line for an unmeasured skill can never leak through.
 */
export function mergeBreakdowns(
  skills: SkillScore[],
  byLabel: Map<string, string>
): SkillBreakdown[] {
  return skills.map((s) => ({
    ...s,
    breakdown: (s.score !== null && byLabel.get(s.label)) || s.read,
  }));
}
