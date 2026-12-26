/**
 * Draft a playbook from your won deals (Gong C-PLAT-04 (2026-12-26), the Revenue Harness gap). A manager or admin asks
 * for a draft: the latest call on each of the company's recent won deals (and, for failure patterns, its lost deals) is
 * read once, and the AI proposes up to MAX_ELEMENTS playbook elements, each with what the won-deal calls established
 * and the call lines it rests on, plus a short list of patterns heard on the lost-deal calls.
 *
 * HONESTY: every citation must name a line that exists on the calls given, or it is dropped; an element with no line on
 * a won-deal call, or a pattern with no line on a lost-deal call, is dropped. The counts (how many won and lost deals'
 * calls touched an element) come from the cited lines and the record of which deal each call was read for, never from
 * the model, and the copy says what was heard and how often, never that anything wins deals. Nothing is stored: the
 * draft becomes the playbook only when the manager presses "Use as our playbook". Pure (no server imports, so the page reads its words and limits too), so it is tested.
 */
import { parseJsonReply } from "@/lib/llm/parseJsonReply";
import { MAX_ELEMENTS, parseElements, type CallLines, type Cite, type Element } from "./playbook";
import { seqNumber } from "../seqNumber";

/** A draft needs the calls of at least this many won deals. */
export const DRAFT_MIN_WON = 5;
/** How far back a deal's latest call may be. */
export const DRAFT_WINDOW_DAYS = 365;
/** How many won and lost deals one draft reads (the latest call on each), and the line budget for each side. */
export const DRAFT_WON_DEALS = 12;
export const DRAFT_LOST_DEALS = 8;
export const DRAFT_WON_LINES = 1320;
export const DRAFT_LOST_LINES = 640;
/** How many deals of each outcome the read looks through to find ones with calls it can open. */
export const DRAFT_SCAN_DEALS = 40;
/** At most this many cited moments are shown under an element or a pattern. */
export const SHOWN_CITES = 3;
export const MAX_FAILURES = 5;
/** The name a drafted playbook starts with (a custom playbook's name is 1 to 40 characters). */
export const DRAFT_NAME = "From our won deals";

export type Outcome = "won" | "lost";
/** A call read for the draft, and the deal it was read for. */
export type DraftCall = CallLines & { dealId: string; outcome: Outcome; version?: number };
export type DraftElement = Element & { established: string; won: number; lost: number; cites: Cite[] };
export type DraftFailure = { text: string; lost: number; cites: Cite[] };
export type PlaybookDraft = { elements: DraftElement[]; failures: DraftFailure[] };
/** What one draft reads: the won and lost deals with a call read, and the calls read. */
export type DraftSample = { won: number; lost: number; calls: number };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The sample in one line, for the page: "Read 12 won and 8 lost deals, 20 calls". Pure. */
export function sampleLine(s: Pick<DraftSample, "won" | "lost" | "calls">): string {
  return `Read ${s.won} won and ${s.lost} lost ${s.lost === 1 && s.won === 1 ? "deal" : "deals"}, ${plural(s.calls, "call", "calls")}`;
}

/** The refusal when too few won deals have calls to read, with the actual counts. Pure. */
export function tooFewSentence(s: DraftSample): string {
  return (
    `A draft needs calls from at least ${DRAFT_MIN_WON} won deals, and there ${s.won === 1 ? "is" : "are"} ${plural(s.won, "won deal", "won deals")} ` +
    `with a call you can open from the last 12 months (and ${plural(s.lost, "lost deal", "lost deals")}). ` +
    `Link calls to your won deals, then draft again.`
  );
}

/** How an element is counted, in words: what was heard and how often, never a verdict. Pure. */
export function countLine(won: number, lost: number, s: Pick<DraftSample, "won" | "lost">): string {
  return `Heard on calls of ${won} of ${s.won} won deals and ${lost} of ${s.lost} lost deals read.`;
}

export const DRAFT_SYSTEM = `You study a sales team's own calls to draft a deal playbook: the few things the reps kept finding out or settling with the customer on calls of deals the team WON. You are given transcripts of calls from deals the team won and deals it lost; each call is marked "won deal" or "lost deal". Answer as JSON only.

Return exactly:
{"elements": [E], "failures": [F]}
where E is {"letter": "...", "name": "...", "question": "...", "established": "...", "cites": [{"call": <call number>, "seq": <line number>}]}
and F is {"text": "...", "cites": [{"call": <call number>, "seq": <line number>}]}

- "elements": at most 10, things the reps found out or settled with the customer on the won-deal calls (for example who decides, the budget, the date that matters). For each: "letter" a label of 1 to 3 letters, "name" at most 40 characters, "question" one question a rep answers about a deal (at most 200 characters), and "established" one plain sentence saying what was found out or settled on those calls.
- For every element, cite every line on ANY call, won deal or lost deal, where that thing was found out or settled, up to 12 lines, so it can be counted how many deals' calls touched it.
- "failures": at most 5 patterns heard on the lost-deal calls (something left unsettled, a concern left unanswered), each one plain sentence describing what was heard, citing the lost-deal lines it rests on.
- Describe what was said on the calls. Never claim that anything causes deals to be won or lost, and never rank reps or name anyone.
- Every element and pattern cites lines: the call's number (C1, C2, ... as given) and the line's [number]. An item with no line is not an item. Use only the transcripts; never guess, assume or invent.`;

/** The calls as the model sees them: C1, C2, ... with the day and whether the deal was won or lost. Pure. */
export function draftMessage(calls: DraftCall[], numbered: (lines: CallLines["lines"]) => string): string {
  const blocks = calls.map((c, i) => `=== C${i + 1} · call on ${c.day ?? c.startedAt.slice(0, 10)} · ${c.outcome} deal ===\n${numbered(c.lines)}`).join("\n\n");
  return `Calls:\n${blocks}`;
}

type RealCite = Cite & { call: DraftCall };

/** Each cite from the model that names a real line on a call given, once. Pure. */
function realCites(raw: unknown, calls: DraftCall[], lineAt: Array<Map<number, number | null>>, max: number): RealCite[] {
  const out: RealCite[] = [];
  for (const c of Array.isArray(raw) ? raw : []) {
    const n = seqNumber(String((c as { call?: unknown })?.call ?? "").replace(/^C/i, ""));
    const seq = seqNumber((c as { seq?: unknown })?.seq);
    const call = Number.isInteger(n) ? calls[n - 1] : undefined;
    if (!call || !Number.isInteger(seq) || !lineAt[n - 1]!.has(seq)) continue;
    if (out.some((k) => k.sessionId === call.sessionId && k.seq === seq)) continue;
    out.push({ sessionId: call.sessionId, seq, atMs: lineAt[n - 1]!.get(seq) ?? null, call });
    if (out.length >= max) break;
  }
  return out;
}

const dealsTouched = (cs: RealCite[], outcome: Outcome) => new Set(cs.filter((c) => c.call.outcome === outcome).map((c) => c.call.dealId)).size;
const bare = (cs: RealCite[]): Cite[] => cs.map(({ sessionId, seq, atMs }) => ({ sessionId, seq, atMs }));

/** A label of 1 to 3 letters or digits: the model's, else the name's first letter or digit. Pure. */
function labelOf(letter: unknown, name: string): string {
  const l = typeof letter === "string" ? letter.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) : "";
  if (l) return l;
  return name.toUpperCase().match(/[A-Z0-9]/)?.[0] ?? "";
}

/**
 * The label, made unique among the draft's labels so far: the letter can't be edited on the draft, so "Budget" and
 * "Buyer" both reading B left two elements under one letter (supervisor round 58). Tries the label, then the name's
 * first two and three letters, then the label with a digit. Pure.
 */
function uniqueLabel(label: string, name: string, taken: Set<string>): string {
  if (!label || !taken.has(label)) return label;
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const tries = [letters.slice(0, 2), letters.slice(0, 3), ...[2, 3, 4, 5, 6, 7, 8, 9].map((d) => `${label.slice(0, 2)}${d}`)];
  return tries.find((t) => t && !taken.has(t)) ?? label;
}

/** Text cut at a word to `max` characters. Pure. */
function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const at = head.lastIndexOf(" ");
  return (at > max / 2 ? head.slice(0, at) : head).trim();
}

/**
 * The model's JSON → a draft whose every cite names a real line. An element needs a line on a won-deal call and must
 * be a valid playbook element (parseElements); a pattern needs a line on a lost-deal call and keeps only those. null
 * when the reply isn't usable or proposes no element (a failed run: nothing is shown as a draft). Pure.
 */
export function parseDraft(raw: string, calls: DraftCall[]): PlaybookDraft | null {
  let j: Record<string, unknown>;
  try {
    j = parseJsonReply(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!j || typeof j !== "object" || !Array.isArray(j.elements)) return null;
  const lineAt = calls.map((c) => new Map(c.lines.map((l) => [l.seq, l.atMs])));
  const elements: DraftElement[] = [];
  const taken = new Set<string>();
  for (const x of j.elements) {
    if (elements.length >= MAX_ELEMENTS) break;
    const o = (x ?? {}) as Record<string, unknown>;
    const name = cut(typeof o.name === "string" ? o.name.trim() : "", 40);
    const question = cut(typeof o.question === "string" ? o.question.trim() : "", 200);
    const checked = parseElements([{ letter: uniqueLabel(labelOf(o.letter, name), name, taken), name, question }]);
    if (!checked.ok) continue;
    const cites = realCites(o.cites, calls, lineAt, 12);
    const won = cites.filter((c) => c.call.outcome === "won");
    if (!won.length) continue;
    const lost = cites.filter((c) => c.call.outcome === "lost");
    const established = cut(typeof o.established === "string" ? o.established.trim() : "", 300);
    taken.add(checked.elements[0]!.letter);
    elements.push({ ...checked.elements[0]!, established, won: dealsTouched(won, "won"), lost: dealsTouched(lost, "lost"), cites: bare([...won, ...lost].slice(0, SHOWN_CITES)) });
  }
  if (!elements.length) return null;
  const failures: DraftFailure[] = [];
  for (const x of Array.isArray(j.failures) ? j.failures : []) {
    if (failures.length >= MAX_FAILURES) break;
    const o = (x ?? {}) as Record<string, unknown>;
    const text = cut(typeof o.text === "string" ? o.text.trim() : "", 300);
    if (!text) continue;
    const lost = realCites(o.cites, calls, lineAt, 12).filter((c) => c.call.outcome === "lost");
    if (!lost.length) continue;
    failures.push({ text, lost: dealsTouched(lost, "lost"), cites: bare(lost.slice(0, SHOWN_CITES)) });
  }
  return { elements, failures };
}
