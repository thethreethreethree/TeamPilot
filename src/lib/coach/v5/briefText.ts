/**
 * The call brief as a person reads it (founder 2026-12-24, from the client and the referrer: "too long and AI").
 *
 * Used on the way in (salesSummary.ts, before the brief is stored) and on the way out (MacroCallView, for briefs stored
 * before the prompt changed), so an old brief stops showing raw **bold** markers, # headings, arrows and AI dashes.
 * Plain words stay as they are. The dash rule mirrors stripAiDashes (salesSuggestFormat.ts, server-only): em and en
 * dashes and runs of "--" become a comma; a normal hyphen ("day-to-day") is left alone.
 */
import { dashRangesToWords } from "@/lib/text/dashRanges";

// Stands in for a comma that replaced a dash, so the tidy-up below touches only those commas and never a real one
// ("U.S., Canada" keeps its comma: cross-exam round 19).
const SWAP = "\u0000";
// Ends before closing markers and sentence marks, so "**See https://acme.com/pricing**" loses its bold markers and a
// full stop after a link stays a full stop (supervisor round 21).
const URL_RE = /(https?:\/\/\S*[^\s*_).,!?;:'"])/;
// Holds a web address's place while the words around it are tidied.
const URL_MARK = "\u0001";

function cleanProse(part: string): string {
  return dashRangesToWords(part)
    .replace(/[ \t]*(→|->|⇒)[ \t]*/g, `${SWAP}, then `) // arrows read as "then"
    .replace(/[ \t]*-{2,}[ \t]*/g, `${SWAP}, `)
    .replace(/[ \t]*[—–][ \t]*/g, `${SWAP}, `)
    .replace(new RegExp(`([.!?:])[ \\t]*${SWAP},[ \\t]*`, "g"), "$1 ")
    .replace(new RegExp(`${SWAP},[ \\t]*([.!?,])`, "g"), "$1")
    .replace(new RegExp(SWAP, "g"), "");
}

export function plainBrief(text: string): string {
  if (!text) return "";
  // A web address is left exactly as written; only the words around it are tidied. It is set aside before ANY rule
  // runs, so "a__b__c" in a link is not read as bold (cross-exam round 20).
  const urls: string[] = [];
  // The two stand-in characters are taken out of the text first, so nothing already in it can pose as one (cross-exam
  // round 21). A markdown rule line ("---") is dropped rather than turned into a lone comma.
  const held = text
    .replace(/[\u0000\u0001]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "")
    .replace(new RegExp(URL_RE.source, "g"), (u) => `${URL_MARK}${urls.push(u) - 1}${URL_MARK}`);
  return held
    .replace(/\*\*([^*]+)\*\*/g, "$1") // **bold** → bold
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*\*/g, "") // a stray unmatched marker
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "") // "## Heading" → "Heading"; "#1 concern" keeps its sign
    .replace(/^[ \t]*[-*][ \t]+/gm, "• ") // "- item" at a line start → "• item"
    .split("\n")
    .map(cleanProse)
    .join("\n")
    .replace(new RegExp(`${URL_MARK}(\\d+)${URL_MARK}`, "g"), (_m, i: string) => urls[Number(i)] ?? "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .trim();
}

/** Words in a brief: an old brief past this is offered a shorter rewrite. */
export const LONG_BRIEF_WORDS = 120;
export function briefWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}
