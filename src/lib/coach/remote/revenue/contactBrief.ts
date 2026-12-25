/**
 * The contact brief (Gong gap C-AI-02 "contact briefs"; founder picker 2026-12-12 "Fresh each time"). One read of the
 * calls a contact was on AND their record (the deals they are on and their role, stage, when they joined, changed role
 * on or left a deal, title or account changes, and the emails / messages / meetings logged with them — dealRecord's
 * loadContactRecord, read as the asker): who they are to the deal, what they care about, the concerns they raised, and
 * what to do next with them. Every point cites a transcript line, or a numbered record line (risks and next steps
 * only: what they care about must rest on their own words on a call). A point with neither is dropped; an empty brief
 * says the calls don't show enough. A record the asker can't open is left out and the brief says so.
 * NEVER STORED: written when asked and shown on the contact page only, so it creates nothing erasure must reach
 * (§3.1.1) and nothing that can go stale behind the reader's back.
 */
import type { CallLines } from "./playbook";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";
import { reportPoints } from "./researchReport";
import type { ReportPoint } from "./researchReportShape";

export { numberRecord } from "./researchReport";

export type ContactBriefBody = { standing: string; happened: ReportPoint[]; risks: ReportPoint[]; next: ReportPoint[] };

/** How many of the contact's newest calls a brief reads, and the shared line budget. */
export const CONTACT_CALLS = 6;
export const CONTACT_LINES = 1200;
export const CONTACT_BRIEF_MAX_S = 90;

const MAX = { happened: 5, risks: 4, next: 4 } as const;

export const CONTACT_BRIEF_SYSTEM = `You brief a salesperson on ONE person at a customer, using the transcripts of calls that person was on and, when it is given, their CONTACT RECORD from the company's own system.
The person is named in the message; other people on the calls are context, not the subject. Answer as JSON only.

Return exactly:
{"standing": "...", "happened": [P], "risks": [P], "next": [P]}
where P is {"text": "...", "cites": [C]} and C is either {"call": "C<n>", "seq": <line number>} for a transcript line, or {"record": "R<n>"} for a record line.

- "standing": one plain sentence on who this person is to the deal now — their role, influence and stance as the calls and the record show it.
- "happened": what this person cares about — their goals, priorities, and what they asked for — at most 5. Each cites the call lines where they said it (a record line is not their words).
- "risks": concerns, objections or doubts this person raised, or what the record shows (taken off a deal, a title or account change), at most 4.
- "next": what to do next with this person, each a short imperative (under 15 words), at most 4.
- Every point cites the lines it rests on: a call's number (C1, C2, ... as given) and the line's [number], or a record line's R number.
  A point with no line is not a point. Never guess, assume or invent. If neither the calls nor the record show something, leave it out.
- The record is what the team logged, not what the person said. It holds only that emails, messages and meetings happened, never their words.`;

/**
 * The message: who the brief is about, the calls, then their record (numbered, `recordBlock`) or a line saying it was
 * left out (null: not open to the asker). Pure, so the subject line and the record label are tested.
 */
export function contactBriefMessage(contact: { name: string | null; title: string | null }, callsText: string, recordBlock?: string | null): string {
  const who = `${contact.name?.trim() || "this contact"}${contact.title?.trim() ? `, ${contact.title.trim()}` : ""}`;
  const record =
    recordBlock === undefined ? "" : recordBlock === null ? "\n\nCONTACT RECORD: not included (it isn't open to the person asking)." : `\n\nCONTACT RECORD (cite a line by its R number):\n${recordBlock}`;
  return `The person: ${who}\n\nCalls:\n${callsText}${record}`;
}

/** The model's JSON → a brief whose every point cites a real call line or record line. null when the reply isn't usable. */
export function parseContactBrief(raw: string, calls: CallLines[], record: string[] = []): ContactBriefBody | null {
  let j: Record<string, unknown>;
  try {
    j = parseJsonReply(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!j || typeof j !== "object" || !("happened" in j || "risks" in j || "next" in j)) return null;
  const body: ContactBriefBody = {
    standing: typeof j.standing === "string" ? j.standing.trim().slice(0, 300) : "",
    happened: reportPoints(j.happened, calls, record, MAX.happened, true),
    risks: reportPoints(j.risks, calls, record, MAX.risks),
    next: reportPoints(j.next, calls, record, MAX.next),
  };
  // A standing line with nothing under it would be an unsupported claim: kept only when some point backs the brief.
  if (!body.happened.length && !body.risks.length && !body.next.length) body.standing = "";
  return body;
}

/** The run claim's key: the asker and the contact, ids only. */
export function contactBriefClaimKey(userId: string, contactId: string): string {
  return `contact-brief:${userId}:${contactId}`;
}
