/**
 * The research report (C-AI-31 Deep Mode, C-AI-11 AI Deep Researcher). One deeper read of a deal or an account:
 * a summary, what the buyer said, the risks, the open questions and suggested next steps — drawn from its calls AND its
 * own record (stage, amount, close date, contacts, logged emails / messages / meetings, to-dos, changes).
 *
 * HONESTY: every point cites what it rests on — a transcript line that exists on one of the calls read ("C2 line 14"),
 * or a numbered line of the record that was read ("R3"). A point with neither is dropped; "what the buyer said" must
 * rest on a call line. A report with no points at all is "not usable", never filler. Stored once per basis (the calls
 * at their transcript versions plus a hash of the record), so the page shows the same report every time and a new call,
 * a corrected transcript or a changed record makes it stale. Pure, so it is tested.
 */
import { createHash } from "node:crypto";
import type { CallLines } from "./playbook";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";
import { basisKey } from "./dealBrief";
import type { ReportCite, ReportPoint, ResearchReportBody, ResearchSection } from "./researchReportShape";
import { seqNumber } from "../seqNumber";

export { RESEARCH_SECTIONS, asReport, type RecordCite, type ReportCite, type ReportPoint, type ResearchReportBody, type ResearchSection } from "./researchReportShape";

const MAX: Record<ResearchSection, number> = { summary: 3, buyer: 8, risks: 6, questions: 5, next: 5 };

/** How much of a deal's or account's calls a report reads: deeper than the brief (5 calls, 900 lines). */
export const RESEARCH_CALLS = 10;
export const RESEARCH_LINES = 2400;
/** Contacts listed in the record (and kept for erasure); the table holds at most 200 ids. */
export const RESEARCH_CONTACTS = 40;
/** Bumped when the prompt changes, so a report written under the old one reads as stale. */
const PROMPT_MARK = "#research-v1";

export const RESEARCH_SYSTEM = `You write a research report for a sales manager on one {subject}, using only its call transcripts and its record. Answer as JSON only.

Return exactly:
{"summary": [P], "buyer": [P], "risks": [P], "questions": [P], "next": [P]}
where P is {"text": "...", "cites": [C]} and C is either {"call": "C<n>", "seq": <line number>} for a transcript line, or {"record": "R<n>"} for a record line.

- "summary": where it stands now and what matters most, at most 3 short points.
- "buyer": what the customer said — their needs, priorities, objections, timing, budget and decision process — at most 8. Each cites the call lines where they said it (a record line is not the buyer's words).
- "risks": what could stop or delay it — from the calls or the record (a stalled stage, a close date that keeps moving, no next call booked, an open to-do long overdue) — at most 6.
- "questions": what is still unknown or unanswered that the rep should find out, at most 5.
- "next": suggested next steps for the rep, each a short imperative (under 15 words), at most 5.
- Every point cites the lines it rests on. A point with no line is not a point. Never guess, assume or invent: if neither the calls nor the record show something, leave it out.
- The record's notes and AI fields were written by the team, not the customer; never present them as the customer's words.`;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The record as the model sees it: each fact line numbered [R1], [R2], ...; headings and "none" lines unnumbered. */
export function numberRecord(text: string): { block: string; lines: string[] } {
  const lines: string[] = [];
  const out = text.split("\n").map((l) => {
    const t = l.trim();
    // "Contact:" opens a contact's record (the contact brief, Gong builder 5): who they are, their title and account.
    const fact = (/^- /.test(t) && !/^- none\b/.test(t)) || /^(Now|Account|Contact):/.test(t);
    if (!fact) return l;
    lines.push(clip(t.replace(/^- /, ""), 300));
    return `[R${lines.length}] ${t}`;
  });
  return { block: out.join("\n"), lines };
}

/**
 * The deal's contacts as record lines. Pure. When more are linked than listed it says so without the total: the total
 * is what this reader can see, and the text is hashed into the report's basis, which must be the same for every reader
 * of the same listed contacts (review round 44).
 */
export function contactsText(contacts: Array<{ name: string; title: string | null; role?: string | null }>, total: number): string {
  const out = [total > contacts.length ? `Contacts (the first ${contacts.length} by name; more are linked):` : "Contacts:"];
  if (!contacts.length) out.push("- none linked");
  for (const c of contacts) out.push(`- ${c.name}${c.title ? `, ${c.title}` : ""}${c.role && c.role !== "other" ? ` (${c.role.replace(/_/g, " ")} on the deal)` : ""}`);
  return out.join("\n");
}

/** Cited points from the model's list: a cite that names no real call line or record line is dropped, then a point
 *  left with no cite. `callsOnly` (what the buyer said): a record line doesn't count. */
export function reportPoints(raw: unknown, calls: CallLines[], record: string[], max: number, callsOnly = false): ReportPoint[] {
  const lineAt = calls.map((c) => new Map(c.lines.map((l) => [l.seq, l.atMs])));
  const out: ReportPoint[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const o = (x ?? {}) as { text?: unknown; cites?: unknown };
    const text = typeof o.text === "string" ? clip(o.text.trim(), 400) : "";
    if (!text) continue;
    const cites: ReportCite[] = [];
    for (const c of Array.isArray(o.cites) ? o.cites : []) {
      const k = (c ?? {}) as { call?: unknown; seq?: unknown; record?: unknown };
      if (k.record != null) {
        if (callsOnly) continue;
        const r = seqNumber(String(k.record).replace(/^R/i, ""));
        if (!Number.isInteger(r) || r < 1 || r > record.length) continue;
        if (!cites.some((y) => "record" in y && y.record === r)) cites.push({ record: r, text: record[r - 1]! });
        continue;
      }
      const n = seqNumber(String(k.call ?? "").replace(/^C/i, ""));
      const seq = seqNumber(k.seq);
      const call = calls[n - 1];
      if (!call || !Number.isInteger(seq) || !lineAt[n - 1]!.has(seq)) continue;
      if (!cites.some((y) => "sessionId" in y && y.sessionId === call.sessionId && y.seq === seq)) cites.push({ sessionId: call.sessionId, seq, atMs: lineAt[n - 1]!.get(seq) ?? null });
    }
    if (cites.length) out.push({ text, cites: cites.slice(0, 5) });
    if (out.length >= max) break;
  }
  return out;
}

/** The model's JSON → a report whose every point cites a real line. null when the reply isn't usable (not stored). */
export function parseResearchReport(raw: string, calls: CallLines[], record: string[]): ResearchReportBody | null {
  let j: Record<string, unknown>;
  try {
    j = parseJsonReply(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const body: ResearchReportBody = {
    summary: reportPoints(j.summary, calls, record, MAX.summary),
    buyer: reportPoints(j.buyer, calls, record, MAX.buyer, true),
    risks: reportPoints(j.risks, calls, record, MAX.risks),
    questions: reportPoints(j.questions, calls, record, MAX.questions),
    next: reportPoints(j.next, calls, record, MAX.next),
    read: { calls: calls.length, recordLines: record.length },
  };
  // A summary with nothing under it would be an unsupported claim: kept only when a section below backs the report.
  if (!body.buyer.length && !body.risks.length && !body.questions.length && !body.next.length) return null;
  return body;
}

/** What a report was read from: the calls at their versions, the record's hash, the prompt. A change makes it stale. */
export function researchBasis(calls: Array<{ sessionId: string; version: number }>, recordText: string): string {
  const rec = createHash("sha256").update(recordText).digest("hex").slice(0, 24);
  return `${basisKey(calls) || "no-calls"}|record:${rec}|${PROMPT_MARK}`;
}

/** The once-claim key for writing a report on this basis (ids and a hash only — never a customer's words). */
export function researchClaimKey(subject: "deal" | "account", id: string, basis: string): string {
  return `research:${subject}:${id}:${createHash("sha256").update(basis).digest("hex").slice(0, 32)}`;
}

/** The user message: the calls (C1, C2, ...) and the numbered record. */
export function researchMessage(callsBlock: string, recordBlock: string): string {
  return `Calls:\n${callsBlock || "(no calls with transcripts)"}\n\nRecord (cite a line by its R number):\n${recordBlock}`;
}
