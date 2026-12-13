/**
 * Links in text the AI wrote for a customer (2026-12-13, with {my_booking_link}; shared by Engage, the post-call
 * follow-up and C.A.R.E.). A link sent under the rep's or the business's name must be one somebody put there: an
 * invented or altered link (a guessed booking page, a look-alike domain) sends the customer somewhere nobody chose. The
 * prompts say this; this code holds it. Pure.
 *
 * What counts as a link (review 2026-12-13): anything starting http(s):// or www., and a bare domain followed by a path
 * ("acme-reset.com/password") — models often drop the scheme. Two links are the same when they lead to the same place:
 * the host compared without scheme, "www." or case, the path compared exactly (a path or token can be case-sensitive),
 * a trailing slash ignored.
 */
// Dashes and backticks end a link too: "https://acme.com/help—it explains" (second review 2026-12-13).
const STOP = `\\s<>"'()[\\]{}“”‘’*—–\``;
// A bare domain counts only with a common web ending, so "Node.js/React" or "v1.2/beta" in a sentence isn't a link.
const TLDS = "com|net|org|io|co|ai|app|dev|us|uk|ca|au|de|fr|es|it|nl|be|ch|me|info|biz|xyz|link|ly|gl|to|so|site|online|store|tech|page|cloud|live|world|email|ph|in|sg|nz|ie|mx|br|gov|edu";
// Labels bounded (a DNS label is at most 63 characters, a name a handful of them): unbounded, a long run like
// "x-x-x-…" with no ending was scanned again from every position — 200k characters took 21 s (second review).
const LINK = new RegExp(`\\b(?:https?:\\/\\/|www\\.)[^${STOP}]+|\\b[a-z0-9-]{1,63}(?:\\.[a-z0-9-]{1,63}){0,8}\\.(?:${TLDS})\\/[^${STOP}]*`, "gi");

/** Each link in the text, trailing sentence punctuation taken off. */
export function linksIn(text: string): string[] {
  return (text.match(LINK) ?? []).map((l) => l.replace(/[.,;:!?_]+$/, ""));
}

/** Where a link leads: host lower-cased without scheme or "www.", the path exactly, no trailing slash. */
export function canonLink(l: string): string {
  const bare = l.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  const cut = bare.search(/[/?#]/);
  const host = (cut < 0 ? bare : bare.slice(0, cut)).toLowerCase();
  const rest = cut < 0 ? "" : bare.slice(cut);
  return (host + rest).replace(/\/+$/, "");
}

/**
 * Links in `written` that lead somewhere `source` doesn't — invented or altered. A domain the source names without a
 * path ("acme.com") allows its home page however it is written ("https://www.acme.com"), as in CARE (second review).
 */
export function newLinks(written: string, source: string): string[] {
  const have = new Set(linksIn(source).map(canonLink));
  return linksIn(written).filter((l) => !givenHas(l, source, have));
}

/** Links in `source` that `written` dropped. */
export function droppedLinks(written: string, source: string): string[] {
  const kept = new Set(linksIn(written).map(canonLink));
  const seen = new Set<string>();
  return linksIn(source).filter((l) => {
    const c = canonLink(l);
    if (kept.has(c) || seen.has(c)) return false;
    seen.add(c);
    return true;
  });
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether `given` holds this link: as a link (same place), or written out with nothing glued to either end — so the
 * knowledge saying "acme.com" allows "https://acme.com", while "acme.co" (a different domain) or "acme.com/he" (a cut
 * path) are not inside "acme.com/help". The host matches in any case, the path only exactly.
 */
function givenHas(link: string, given: string, givenLinks: Set<string>): boolean {
  const c = canonLink(link);
  if (givenLinks.has(c)) return true;
  const cut = c.search(/[/?#]/);
  const host = cut < 0 ? c : c.slice(0, cut);
  const rest = cut < 0 ? "" : c.slice(cut);
  const re = new RegExp(`(?:^|[^a-z0-9.\\-/@])(?:https?:\\/\\/)?(?:www\\.)?${escapeRe(host)}(?=[^a-z0-9.\\-]|\\.(?![a-z0-9])|$)`, "gi");
  for (const m of given.matchAll(re)) {
    const after = given.slice((m.index ?? 0) + m[0].length);
    if (!rest) return true; // the domain itself (its home page) when the business named the domain
    if (after.startsWith(rest) && !/^[a-z0-9\-_~%]/i.test(after.slice(rest.length))) return true;
  }
  return false;
}

/**
 * C.A.R.E. replies (2026-12-13): a reply goes straight to a customer, so a link it holds must have been GIVEN to it by
 * the business — its knowledge or product context (the system prompt; never the customer's own message or a forwarded
 * thread). Only a link nobody gave is taken out; the rest of the reply stands — dropping or handing off the whole answer
 * would leave the customer waiting over one bad link.
 */
export function withoutUngivenLinks(reply: string, given: string): { text: string; removed: string[] } {
  const givenLinks = new Set(linksIn(given).map(canonLink));
  const removed: string[] = [];
  // Each link taken out where it stands — a text delete of "https://acme.co" also cut into "https://acme.com/help"
  // (second review). Trailing sentence punctuation stays.
  let text = reply.replace(LINK, (m) => {
    const l = m.replace(/[.,;:!?_]+$/, "");
    if (givenHas(l, given, givenLinks)) return m;
    removed.push(l);
    return m.slice(l.length);
  });
  if (!removed.length) return { text: reply, removed };
  text = text.replace(/[ \t]{2,}/g, " ").replace(/ +([.,;:!?])/g, "$1").replace(/[ \t]+\n/g, "\n").trim();
  return { text, removed };
}
