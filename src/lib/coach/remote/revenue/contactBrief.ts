/**
 * The contact brief (Gong gap C-AI-02 "contact briefs"; founder picker 2026-12-12 "Fresh each time"). One read of the
 * calls a contact was on: who they are to the deal, what they care about, the concerns they raised, and what to do next
 * with them — every point citing transcript lines (the deal brief's parser: a point with no line is dropped, an empty
 * brief says the calls don't show enough). NEVER STORED: written when asked and shown on the contact page only, so it
 * creates nothing erasure must reach (§3.1.1) and nothing that can go stale behind the reader's back.
 */
export { parseDealBrief as parseContactBrief, type DealBriefBody as ContactBriefBody } from "./dealBrief";

/** How many of the contact's newest calls a brief reads, and the shared line budget. */
export const CONTACT_CALLS = 6;
export const CONTACT_LINES = 1200;

export const CONTACT_BRIEF_SYSTEM = `You brief a salesperson on ONE person at a customer, using only the transcripts of calls that person was on.
The person is named in the message; other people on the calls are context, not the subject. Answer as JSON only.

Return exactly:
{"standing": "...", "happened": [P], "risks": [P], "next": [P]}
where P is {"text": "...", "cites": [{"call": <call number>, "seq": <line number>}]}

- "standing": one plain sentence on who this person is to the deal now — their role, influence and stance as the calls show it.
- "happened": what this person cares about — their goals, priorities, and what they asked for — at most 5.
- "risks": concerns, objections or doubts this person raised, at most 4.
- "next": what to do next with this person, each a short imperative (under 15 words), at most 4.
- Every point cites the lines it rests on: the call's number (C1, C2, ... as given) and the line's [number].
  A point with no line is not a point. Never guess, assume or invent. If the calls don't show something, leave it out.`;

/** The message: who the brief is about, then the calls. Pure, so the subject line is tested. */
export function contactBriefMessage(contact: { name: string | null; title: string | null }, callsText: string): string {
  const who = `${contact.name?.trim() || "this contact"}${contact.title?.trim() ? `, ${contact.title.trim()}` : ""}`;
  return `The person: ${who}\n\nCalls:\n${callsText}`;
}
