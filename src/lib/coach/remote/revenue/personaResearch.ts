/**
 * Research before you reach out (Gong gap C-ACCT-12, the internal-data version). For a contact with few or no calls:
 * what people with the same job title said on the company's OWN calls — their priorities and their pain points — each
 * point citing the call lines it rests on, with how many calls and people it was drawn from.
 *
 * HONESTY: it reads only the company's own calls and record. No web, no outside data, no enrichment: the page says so.
 * It mirrors what similar people said, counted; it is never a prediction or a verdict about this person, and the person's
 * name never reaches the model. Counts come from the record (which calls were cited, who was on them), never from the
 * model. Not stored: written on a press, shown on the page, gone when the page is left. Pure, so it is tested.
 */
import { createHash } from "node:crypto";
import type { CallLines, Cite } from "./playbook";
import { points } from "./dealBrief";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";

/** How many of the matched people's newest calls one run reads, and the shared line budget. */
export const PERSONA_CALLS = 8;
export const PERSONA_LINES = 1600;
/** How many contacts the title match reads at most; past it the read fails rather than match from part of the list. */
export const PERSONA_SCAN_MAX = 20_000;

/**
 * THE MATCH RULE (stated on the page, tested both ways): two job titles match when they have the same words. Case,
 * word order, punctuation and the small words below don't count; "Vice President" reads as "VP", and "Sr", "Jr", "Mgr",
 * "Dir" read as "Senior", "Junior", "Manager", "Director". Nothing else is close enough: "Head of Operations" is not "VP
 * Operations", and "VP Sales" is not "VP Sales Operations".
 */
export const MATCH_RULE =
  'Same job title words: case, word order, punctuation and "of", "and", "the", "for" don\'t count; "Vice President" reads as "VP".';
const SMALL = new Set(["of", "and", "the", "for", "a", "an", "at", "in", "to"]);
const SAME: Record<string, string> = { sr: "senior", jr: "junior", mgr: "manager", dir: "director" };

/** A title's words, normalized and sorted; [] when it has none. Pure. */
export function titleWords(title: string | null | undefined): string[] {
  const t = (title ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bvice[\s-]+president\b/g, "vp");
  const words = t
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !SMALL.has(w))
    .map((w) => SAME[w] ?? w);
  return [...new Set(words)].sort();
}

/** Whether two titles match under MATCH_RULE. An empty title matches nothing. Pure. */
export function sameTitle(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = titleWords(a);
  const y = titleWords(b);
  return x.length > 0 && x.length === y.length && x.every((w, i) => w === y[i]);
}

/**
 * Words a database pre-filter can require in the raw title (ilike, case-insensitive): words that no alias can produce,
 * so every title that matches also contains them as typed. At most two. [] means read every contact. Pure.
 */
export function prefilterWords(title: string | null | undefined): string[] {
  const produced = new Set(["vp", ...Object.values(SAME)]);
  return titleWords(title)
    .filter((w) => !produced.has(w) && w.length >= 3)
    .sort((a, b) => b.length - a.length)
    .slice(0, 2);
}

export type PersonaPoint = { text: string; cites: Cite[]; calls: number; people: number };
export type PersonaResearchBody = { priorities: PersonaPoint[]; pains: PersonaPoint[]; read: { calls: number; people: number } };

const MAX = { priorities: 5, pains: 5 } as const;

export const PERSONA_SYSTEM = `You help a salesperson prepare to reach out to someone new. You are given transcripts of the company's OWN past calls with customers who hold one job title. You never see the person they will contact, and you say nothing about them.
Answer as JSON only.

Return exactly:
{"priorities": [P], "pains": [P]}
where P is {"text": "...", "cites": [{"call": <call number>, "seq": <line number>}]}

- "priorities": goals, priorities and initiatives these customers raised, at most 5. Phrase each as what was said on these calls ("People in this role asked about ..."), never as a prediction about anyone.
- "pains": problems, frustrations and pain points these customers raised, at most 5, phrased the same way.
- Prefer points raised on more than one call, and cite every call where it came up.
- Every point cites the lines it rests on: the call's number (C1, C2, ... as given) and the line's [number]. A point with no line is not a point.
- Use only the transcripts. No outside knowledge of companies, people, industries or the web. Never guess, assume or invent: if the calls don't show something, leave it out.`;

/** The user message: the title and the calls. The person's name is never in it. Pure. */
export function personaMessage(title: string, callsText: string): string {
  return `Job title these customers hold: ${title.trim()}\n\nCalls:\n${callsText}`;
}

/**
 * Each point with how many calls it cites and how many matched people were on those calls (`peopleByCall`: a call's
 * session id → the matched contacts linked to it). From the record, not the model. Pure.
 */
function counted(ps: Array<{ text: string; cites: Cite[] }>, peopleByCall: Record<string, string[]>): PersonaPoint[] {
  return ps.map((p) => {
    const calls = [...new Set(p.cites.map((c) => c.sessionId))];
    const people = new Set(calls.flatMap((s) => peopleByCall[s] ?? []));
    return { text: p.text, cites: p.cites, calls: calls.length, people: people.size };
  });
}

/** The people across the calls read. Pure. */
export function peopleIn(calls: Array<{ sessionId: string }>, peopleByCall: Record<string, string[]>): number {
  return new Set(calls.flatMap((c) => peopleByCall[c.sessionId] ?? [])).size;
}

/** The model's JSON → cited, counted points. null when the reply isn't usable or has no point (nothing is stored). */
export function parsePersonaResearch(raw: string, calls: CallLines[], peopleByCall: Record<string, string[]>): PersonaResearchBody | null {
  let j: Record<string, unknown>;
  try {
    j = parseJsonReply(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const body: PersonaResearchBody = {
    priorities: counted(points(j.priorities, calls, MAX.priorities), peopleByCall),
    pains: counted(points(j.pains, calls, MAX.pains), peopleByCall),
    read: { calls: calls.length, people: peopleIn(calls, peopleByCall) },
  };
  if (!body.priorities.length && !body.pains.length) return null;
  return body;
}

/** The run claim's key: the asker and the contact (ids), and a one-way hash of the calls read. Never a customer's words. */
export function personaClaimKey(userId: string, contactId: string, calls: Array<{ sessionId: string; version: number }>): string {
  const basis = calls.map((c) => `${c.sessionId}:${c.version}`).sort().join(",");
  return `persona:${userId}:${contactId}:${createHash("sha256").update(basis).digest("hex").slice(0, 32)}`;
}
