/**
 * Rephrase an email in another tone (gap C-ENG-42; Gong "rephrase / adjust tone"). The rep's own words in, the same
 * message in a different register out — never new content. Pinned by parseRephrase: an answer that brings a number the
 * rep didn't write (a price, a date, a discount) is refused, because a rewrite that invents a fact would be sent under
 * the rep's name. Nothing is saved or sent: the rewrite replaces the text on screen, with an undo. Pure.
 */
import { droppedLinks, newLinks } from "@/lib/text/links";
export const TONES = ["shorter", "friendlier", "formal", "direct", "grammar"] as const;
export type Tone = (typeof TONES)[number];
export const TONE_WORDS: Record<Tone, string> = {
  shorter: "Shorter",
  friendlier: "Friendlier",
  formal: "More formal",
  direct: "More direct",
  grammar: "Fix spelling and grammar",
};
const TONE_ASK: Record<Tone, string> = {
  shorter: "Make it shorter: keep every point, cut filler and repetition.",
  friendlier: "Make it warmer and friendlier, still professional.",
  formal: "Make it more formal and polished.",
  direct: "Make it more direct: lead with the point and the ask.",
  grammar: "Fix spelling, grammar and punctuation only; change nothing else.",
};
export const REPHRASE_MIN = 10;
export const REPHRASE_MAX = 4000;

export const REPHRASE_SYSTEM = `You rewrite a sales email a rep wrote, in the tone they ask for.
Rules:
- Keep the meaning, every fact, name, number, date, price and link exactly as written. Add none.
- Do not add claims, promises, offers, greetings with names, or a signature that are not in the email.
- Keep the same language as the email.
- Answer with the rewritten email text only: no subject line, no notes, no quotes around it.`;

export function rephrasePrompt(text: string, tone: Tone): string {
  return `${TONE_ASK[tone]}\n\nEmail:\n"""\n${text}\n"""`;
}

/** Every run of digits in a text ("$1,200" → 1200 is one number; "3/14" is 3 and 14). */
const numbersIn = (s: string) => new Set((s.match(/\d[\d,.]*\d|\d/g) ?? []).map((n) => n.replace(/[,.](?=\d{3}\b)/g, "").replace(/[.,]$/, "")));

/**
 * The model's answer as the rewritten email, or null when it isn't usable: empty, too long, the same text back, or
 * carrying a number the rep's email doesn't (an invented fact), or a link changed, added or dropped. Wrapping quotes or a code fence are taken off.
 */
export function parseRephrase(answer: string, original: string): string | null {
  let t = answer.trim().replace(/^```[a-z]*\s*|\s*```$/g, "").trim();
  if (/^"""[\s\S]*"""$/.test(t)) t = t.slice(3, -3).trim();
  else if (/^"[\s\S]*"$/.test(t) && !t.slice(1, -1).includes('"')) t = t.slice(1, -1).trim();
  if (!t || t.length > REPHRASE_MAX || t === original.trim()) return null;
  const had = numbersIn(original);
  for (const n of numbersIn(t)) if (!had.has(n)) return null;
  // Links (links.ts): none new or altered, none dropped — "every link exactly as written" held as code, not only asked.
  if (newLinks(t, original).length || droppedLinks(t, original).length) return null;
  return t;
}
