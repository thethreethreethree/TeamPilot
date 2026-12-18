import { BONUSES, ELEMENTS, SECTIONS, type RubricElement, type SectionId } from "@/lib/coach/pitchScore/rubric";
import { REMOTE_BONUSES, REMOTE_ELEMENTS } from "@/lib/coach/pitchScore/rubricRemote";

/**
 * Library → "Find a moment" (founder's Coaching mode edits, 2026-12-18): "What are you struggling with?" + "Who do you want
 * to look up?" → the parts of recorded calls where that skill happens ("fast forward to 2:03 when Aaron is closing").
 *
 * No model call: the scorer already graded every rubric element of a scored call with the second it happened
 * (pitch_score_elements.timestamp_s). The question is matched to rubric elements by words, and those graded moments are
 * the results. A question that names no rubric skill ("not interested") falls back to the words said on the call.
 */

/** Words that name a section without appearing in its elements' labels. Lower case, stems (see stem()). */
const SECTION_WORDS: Record<SectionId, readonly string[]> = {
  introduction: ["intro", "introduct", "open", "opener", "greet", "rapport", "start", "hook", "first"],
  discovery: ["discover", "question", "need", "pain", "qualif", "usage", "bill", "speed"],
  consulting: ["consult", "pitch", "present", "presentation", "value", "explain", "benefit", "checklist", "price"],
  close: ["close", "closing", "clos", "sign", "enrol", "enroll", "commit", "book", "deposit", "deal", "sale"],
  transitions: ["transition", "bridge", "pivot", "segue"],
  delivery: ["deliver", "tone", "pace", "confiden", "talk", "listen", "energy", "voice"],
};

/** Phrases that name one element; checked against the whole question. */
const ELEMENT_PHRASES: Array<{ re: RegExp; ids: readonly string[] }> = [
  { re: /objection|push ?back|not interested|too expensive|think about it|brush ?off|stall/, ids: ["deliv.objectionHandling"] },
  { re: /talk(ing)? too much|listen/, ids: ["deliv.talkListen"] },
  { re: /\btone\b|certain|confiden/, ids: ["deliv.tone"] },
  { re: /\bpace\b|too fast|rush/, ids: ["deliv.pace"] },
  // The two a rep asks about in their own words, not the rubric's (2026-12-18).
  { re: /next steps?|follow[ -]?ups?|call ?backs?|next (meeting|call|appointment)|set(ting)? (an? |the )?(appointment|meeting)/, ids: ["bonus.hardFollowUp"] },
  { re: /gate ?keeper|decision[ -]?makers?|spouse|wife|husband/, ids: ["bonus.decisionMakerJoins", "bonus.nonDecisionMakerSave"] },
];

const STOP = new Set(["the", "and", "for", "with", "how", "does", "did", "do", "what", "when", "who", "why", "you", "your", "are", "was", "his", "her", "their", "they", "that", "this", "get", "got", "can", "cant", "im", "i", "a", "an", "to", "of", "on", "in", "at", "is", "it", "my", "me", "be", "struggling", "struggle", "help", "better", "good", "great", "best", "example", "examples", "show", "find", "look", "up", "an", "account", "accounts", "customer", "customers", "call", "calls"]);

export function stem(w: string): string {
  let s = w.toLowerCase().replace(/[^a-z]/g, "");
  for (const suf of ["ing", "ed", "es", "s"]) {
    if (s.length > suf.length + 3 && s.endsWith(suf)) {
      s = s.slice(0, -suf.length);
      break;
    }
  }
  return s;
}

export function questionWords(q: string): string[] {
  return q
    .toLowerCase()
    .split(/[^a-z']+/)
    .map((w) => w.replace(/'/g, ""))
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

/** Every element id in either rubric — door ids and phone/video ids — so a call scored on either one matches. */
const ALL_ELEMENTS: readonly RubricElement[] = [...ELEMENTS, ...REMOTE_ELEMENTS.filter((e) => !ELEMENTS.some((d) => d.id === e.id))];
/** Bonuses are graded moments too (pitch_score_events, type "bonus"): an icebreaker, a buying question, a follow-up set. */
const ALL_BONUSES: ReadonlyArray<{ id: string; label: string }> = [...BONUSES, ...REMOTE_BONUSES.filter((b) => !BONUSES.some((d) => d.id === b.id))];
/** Every item a question can name: the scored elements, then the bonuses. */
const ALL_ITEMS: ReadonlyArray<{ id: string; label: string }> = [...ALL_ELEMENTS, ...ALL_BONUSES];
/** A bonus id: read from pitch_score_events rather than pitch_score_elements. */
export const isBonusId = (id: string): boolean => ALL_BONUSES.some((b) => b.id === id);

export type MomentTopic = { label: string; elementIds: string[] };

/**
 * The rubric elements a question is about, or null when it names none. A named element wins over its whole section
 * ("price objection" is objection handling, not all of Consulting).
 */
export function topicFor(question: string, names: readonly string[] = []): MomentTopic | null {
  const lowered = question.toLowerCase();
  // A teammate's name in the question ("how does Aaron close") is the "who", never the "what".
  const nameWords = new Set(names.flatMap((n) => n.toLowerCase().split(/\s+/)).filter(Boolean));
  const words = questionWords(lowered).filter((w) => !nameWords.has(w));
  const stems = words.map(stem);

  // Every skill the question names ("my pace and tone" is both).
  const phraseIds = [...new Set(ELEMENT_PHRASES.filter((p) => p.re.test(lowered)).flatMap((p) => p.ids))];
  if (phraseIds.length) {
    return { label: phraseIds.map((id) => ALL_ITEMS.find((e) => e.id === id)?.label ?? id).join(", "), elementIds: phraseIds };
  }
  // An element's own label ("speed test", "deposit", "options close").
  const labelHits = ALL_ITEMS.filter((e) => {
    const labelStems = questionWords(e.label).map(stem).filter((s) => s.length >= 4);
    return labelStems.length > 0 && labelStems.every((s) => stems.some((q) => q === s || q.startsWith(s) || s.startsWith(q)));
  });
  if (labelHits.length > 0) {
    return { label: labelHits.length === 1 ? labelHits[0]!.label : labelHits.map((e) => e.label).join(", "), elementIds: [...new Set(labelHits.map((e) => e.id))] };
  }
  // A section by its words ("closing" → Close).
  const sections = SECTIONS.filter((s) => SECTION_WORDS[s.id].some((w) => stems.some((q) => q === w || q.startsWith(w) || w.startsWith(q) && q.length >= 4)));
  if (sections.length > 0) {
    const ids = ALL_ELEMENTS.filter((e) => sections.some((s) => s.id === e.section)).map((e) => e.id);
    return { label: sections.map((s) => s.label).join(", "), elementIds: [...new Set(ids)] };
  }
  return null;
}

/** The stretch of the call to play for one graded moment: a few seconds before it, a minute in all. */
export function momentWindow(timestampS: number, durationS?: number | null): { startMs: number; endMs: number } {
  const startMs = Math.max(0, Math.round(timestampS * 1000) - 3000);
  let endMs = startMs + 60_000;
  if (durationS && durationS > 0) endMs = Math.min(endMs, Math.round(durationS * 1000));
  if (endMs - startMs < 1000) endMs = startMs + 1000;
  return { startMs, endMs };
}

/** Best examples first: a hit before a partial, more points before fewer, newer before older. */
export function rankMoments<T extends { grade: string; points: number; at: string }>(rows: T[]): T[] {
  const g = (x: string) => (x === "hit" ? 0 : x === "partial" ? 1 : 2);
  return [...rows].sort((a, b) => g(a.grade) - g(b.grade) || b.points - a.points || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/** An element's or bonus's label in either scorecard, for the result line ("Simple close"). */
export function elementLabel(id: string): string {
  return ALL_ITEMS.find((e) => e.id === id)?.label ?? "This skill";
}
