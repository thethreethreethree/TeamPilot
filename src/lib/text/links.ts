/**
 * Links in text the AI wrote for a customer (2026-12-13, with {my_booking_link}; shared by Engage, the post-call
 * follow-up and C.A.R.E.). A link sent under the rep's name must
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

/** A link compared loosely: no scheme, no "www.", no trailing slash, lower case. */
const loose = (l: string) => l.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "").toLowerCase();

/**
 * C.A.R.E. replies (2026-12-13): a reply goes straight to a customer, so a link it holds must have been GIVEN to it —
 * in the business's knowledge, the product context or the conversation. Matched loosely (the knowledge may write
 * "acme.com/help" and the reply "https://acme.com/help/"), so only a link nobody gave is taken out. The rest of the reply
 * stands: dropping or handing off the whole answer would leave the customer waiting over one bad link.
 */
export function withoutUngivenLinks(reply: string, given: string): { text: string; removed: string[] } {
  const source = given.toLowerCase().replace(/https?:\/\/(www\.)?/g, "").replace(/(^|[\s(])www\./g, "$1");
  const removed = linksIn(reply).filter((l) => !source.includes(loose(l)));
  if (!removed.length) return { text: reply, removed };
  let text = reply;
  for (const l of removed) text = text.split(l).join("");
  text = text.replace(/[ \t]{2,}/g, " ").replace(/ +([.,;:!?])/g, "$1").replace(/[ \t]+\n/g, "\n").trim();
  return { text, removed };
}
