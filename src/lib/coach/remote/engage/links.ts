/**
 * Links in an email the AI wrote or rewrote (2026-12-13, with {my_booking_link}). A link sent under the rep's name must
 * be one the rep put there: an invented or altered link (a guessed booking page, a typo'd domain) sends the customer
 * somewhere nobody chose. Both AI paths — the tone rewrite and the step draft — say this in their prompt, and this code
 * holds it: every link in the AI's text must appear, character for character, in the rep's own text. Pure.
 */
const LINK = /\bhttps?:\/\/[^\s<>"'()[\]{}]+/gi;

/** Each link in the text, trailing sentence punctuation taken off. */
export function linksIn(text: string): string[] {
  return (text.match(LINK) ?? []).map((l) => l.replace(/[.,;:!?]+$/, ""));
}

/** Links in `written` that `source` doesn't contain — invented or altered. */
export function newLinks(written: string, source: string): string[] {
  const have = new Set(linksIn(source));
  return linksIn(written).filter((l) => !have.has(l));
}

/** Links in `source` that `written` dropped. */
export function droppedLinks(written: string, source: string): string[] {
  const kept = new Set(linksIn(written));
  return [...new Set(linksIn(source))].filter((l) => !kept.has(l));
}
