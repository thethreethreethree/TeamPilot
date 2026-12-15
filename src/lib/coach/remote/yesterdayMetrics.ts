/**
 * Yesterday's Metrics on Today (founder edits 2026-11-30, E6; MACRO-MODE-SPEC "Founder edits"). Pure.
 *
 * The founder's sketch: under Yesterday, "Next Meeting's Focus", then Talk/Listen, Rate of speech, Tone, Questions and
 * Objection handling, each out of 100. Each score is counted from the rubric the call was scored with — the element's
 * points over its maximum, averaged over yesterday's scored calls, as a whole number out of 100. A call where the
 * element was marked "doesn't apply" is left out of that element; an element no call graded shows no number (never 0).
 * Nothing is written by a model.
 */
import { rubricByVersion } from "@/lib/coach/pitchScore/rubricRegistry";

/** The five skills, in the sketch's order, each with the rubric element it is read from (same id in both rubrics). */
export const YESTERDAY_SKILLS = [
  { key: "talkListen", label: "Talk / listen", elementId: "deliv.talkListen" },
  { key: "pace", label: "Rate of speech", elementId: "deliv.pace" },
  { key: "tone", label: "Tone", elementId: "deliv.tone" },
  { key: "questions", label: "Questions", elementId: "deliv.questionQuality" },
  { key: "objections", label: "Objection handling", elementId: "deliv.objectionHandling" },
] as const;
export type SkillKey = (typeof YESTERDAY_SKILLS)[number]["key"];

export function skillScores(
  pitches: Array<{ id: string; rubric_version: string | null }>,
  elements: Array<{ pitch_id: string; element_id: string; grade: string; points: number | string | null }>,
): { scored: number; skills: Array<{ key: SkillKey; label: string; score: number | null; calls: number }> } {
  const versionOf = new Map(pitches.map((p) => [String(p.id), p.rubric_version]));
  const sums = new Map<string, { sum: number; n: number }>();
  for (const e of elements) {
    if (!versionOf.has(String(e.pitch_id)) || e.grade === "na") continue;
    const max = rubricByVersion(versionOf.get(String(e.pitch_id))).elementsById.get(e.element_id)?.points;
    if (!max) continue;
    const pts = Math.max(0, Math.min(max, Number(e.points ?? 0)));
    const s = sums.get(e.element_id) ?? { sum: 0, n: 0 };
    s.sum += pts / max;
    s.n += 1;
    sums.set(e.element_id, s);
  }
  return {
    scored: pitches.length,
    skills: YESTERDAY_SKILLS.map((k) => {
      const s = sums.get(k.elementId);
      return { key: k.key, label: k.label, score: s && s.n ? Math.round((s.sum / s.n) * 100) : null, calls: s?.n ?? 0 };
    }),
  };
}

/** The next booked call: the open deal whose next call is soonest, today or later. */
export function nextBookedCall<T extends { id: string; status: string; nextCallDate: string | null }>(prospects: T[], today: string): T | null {
  return (
    prospects
      .filter((p) => p.status === "open" && p.nextCallDate && p.nextCallDate >= today)
      .sort((a, b) => a.nextCallDate!.localeCompare(b.nextCallDate!) || a.id.localeCompare(b.id))[0] ?? null
  );
}

/** The focus for that call: the agenda and the things to bring up the last call's brief wrote for the next meeting. */
export function meetingFocus(nextMeeting: unknown): { agenda: string[]; bringUp: string[] } {
  const nm = (nextMeeting ?? {}) as { agenda?: unknown; bring_up?: unknown };
  const texts = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .map((x) => (x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string" ? String((x as { text: string }).text).trim() : ""))
      .filter(Boolean)
      .slice(0, 3);
  return { agenda: texts(nm.agenda), bringUp: texts(nm.bring_up) };
}

/**
 * The same five skills for ONE call (Action Mode edits 2026-12-15: "Move Talk/listen, rate of speech, tone, questions …
 * to the recordings section, on top of what you did well"). Read from the call's own graded elements: points over the
 * element's maximum, as a whole number out of 100. "Doesn't apply" or not graded → no number (never 0). Pure.
 */
export function callSkillScores(
  elements: Array<{ elementId: string; grade: string; points: number | null; maxPoints: number | null }>,
): Array<{ key: SkillKey; label: string; score: number | null }> {
  const byId = new Map(elements.map((e) => [e.elementId, e]));
  return YESTERDAY_SKILLS.map((k) => {
    const e = byId.get(k.elementId);
    if (!e || e.grade === "na" || !e.maxPoints) return { key: k.key, label: k.label, score: null };
    const pts = Math.max(0, Math.min(e.maxPoints, Number(e.points ?? 0)));
    return { key: k.key, label: k.label, score: Math.round((pts / e.maxPoints) * 100) };
  });
}
