import { contractEvent } from "./revenue/dealContract";
import { dealTypeEvent } from "./revenue/dealType";
import { categoryValue } from "./revenue/dealCategory";
import { newLinks } from "@/lib/text/links";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";
import { dashRangesToWords } from "@/lib/text/dashRanges";
/**
 * Remote Sales Macro Mode (docs/rss/MACRO-MODE-SPEC.md, 0303) — the pure parts of the follow-up draft and the daily
 * brain dump, kept apart from the routes so their guards are tested without a model or a database.
 *
 * FOLLOW-UP DRAFT: an email or a text the rep edits and sends themselves. Nothing is sent from here (§3.3 — the rep
 * stays the author). The draft is built from the call and its stored brief, never from a template.
 *
 * DAY PLAN: "Hello <name>, what is our to-do list for the day?" The rep writes their day; the model only ORGANIZES it
 * (times, order, the two needle movers). It may not add work the rep did not write: an item sharing no word with the
 * brain dump is dropped, and the needle movers must come from the items.
 */

export const FOLLOWUP_SYSTEM = `You write a follow-up message from a sales rep to the prospect they just spoke with, as JSON only.

Return exactly: {"subject": ..., "body": ...}
Tone: friendly, to the point and confident, like a rep who enjoyed the conversation. Not stiff or all business.
- Open warmly, using the prospect's first name if the transcript gives it (e.g. "Good talking with you today, Sam.").
- Then the facts: what you need from them and what you will do, in plain, confident sentences ("I'll review…",
  "Send me…"). No hedging, no filler, no sales jargon.
- Close warmly and personally (e.g. "Great speaking with you!" or "Looking forward to it!").
- channel "email": a short subject line and a body of 60-160 words: thank them, restate what was agreed (the next
  steps given), and propose the next contact. Sign off with the rep's first name only if it is given.
- channel "text": subject null and a body under 300 characters.
Never use dashes of any kind between words or clauses (no em dash, no en dash, no " - "): they read as written by AI.
Use commas or a new sentence instead. Hyphenated words like "follow-up" are fine.
Use only facts from the transcript and the next steps given. Never promise a price, discount or date that was not said.
Plain words, no placeholders like [Name]. If a name is unknown, write around it.`;

/**
 * Action Mode edits (2026-12-15): "take away the dashes, it looks AI with the dashes." The prompt asks; this enforces,
 * so a dash the model writes anyway never reaches the rep. A dash between numbers is a range ("9–5" → "9 to 5"); any
 * other em dash, en dash or spaced hyphen becomes a comma. Hyphenated words ("follow-up") are untouched. Pure.
 */
export function withoutDashes(text: string): string {
  // The one range rule every cleaner shares (supervisor round 20): before, this kept its own copy, which turned a spaced
  // clause dash between numbers into "to" and "Jan–Mar" into "Jan, Mar". A spaced hyphen between two numbers
  // ("10 - 15") is left as written: it may be a range or a pause, and a comma would change it either way.
  return dashRangesToWords(text)
    .replace(/\s*[—–]\s*|\s*-{2,}\s*|(?<!\d)\s+-\s+|\s+-\s+(?![$£€]?\d)/g, ", ")
    .replace(/,\s*([.!?,])/g, "$1")
    .replace(/^,\s*/gm, "");
}

export type FollowUpDraft = { subject: string | null; body: string };

/** `source` (2026-12-13, links.ts): what the model was given; a link in the draft must appear in it, exactly. */
export function parseFollowUp(raw: string, channel: "email" | "text", source?: string): FollowUpDraft | null {
  let j: unknown;
  try {
    j = parseJsonReply(raw);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const o = j as { subject?: unknown; body?: unknown };
  const body = typeof o.body === "string" ? o.body.trim() : "";
  if (!body) return null;
  // A leftover template slot means the model guessed at a fact it did not have; refuse rather than send it to a rep.
  if (/\[(name|company|date|price|first name|your name)\]/i.test(body)) return null;
  // A link nobody gave it (a guessed booking page or website) is the same guess, sent under the rep's name. Checked on
  // the text as it will be stored — after the cut — so a link cut short is caught too (review 2026-12-13).
  const kept = withoutDashes(body).slice(0, channel === "text" ? 480 : 4000);
  if (source !== undefined && newLinks(kept, source).length) return null;
  if (channel === "text") return { subject: null, body: kept };
  const subject = typeof o.subject === "string" && o.subject.trim() ? withoutDashes(o.subject.trim()).slice(0, 140) : null;
  return { subject, body: kept };
}

export const DAY_PLAN_SYSTEM = `A sales rep is planning their day. They wrote what is on it in their own words. Organize it, as JSON only.

Return exactly: {"items": [{"time": ..., "what": ...}], "needle_movers": [..., ...]}
- items: every task, meeting or follow-up they wrote, in time order; "time" is "HH:MM" (24-hour) if they gave one, else
  null; "what" is the item in their words, under 15 words. Do NOT add anything they did not write.
- needle_movers: the TWO items that would move their sales forward most today, copied exactly from items[].what. If
  they named their own, use theirs.`;

export type DayPlan = { items: Array<{ time: string | null; what: string }>; needleMovers: string[] };

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  );

/** Validate the organized plan against what the rep actually wrote. Pure. */
export function parseDayPlan(raw: string, dump: string): DayPlan | null {
  let j: unknown;
  try {
    j = parseJsonReply(raw);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const said = words(dump);
  const o = j as { items?: unknown; needle_movers?: unknown };
  const items = (Array.isArray(o.items) ? o.items : [])
    .slice(0, 15)
    .flatMap((x) => {
      if (!x || typeof x !== "object") return [];
      const what = typeof (x as { what?: unknown }).what === "string" ? (x as { what: string }).what.trim().slice(0, 140) : "";
      if (!what) return [];
      // Organize, never add: an item with no word from the brain dump was invented.
      if (![...words(what)].some((w) => said.has(w))) return [];
      const t = (x as { time?: unknown }).time;
      const time = typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : null;
      return [{ time, what }];
    })
    .sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));
  const listed = new Set(items.map((i) => i.what));
  const needleMovers = (Array.isArray(o.needle_movers) ? o.needle_movers : [])
    .filter((n): n is string => typeof n === "string" && listed.has(n.trim()))
    .map((n) => n.trim())
    .slice(0, 2);
  return { items, needleMovers };
}

/** Yesterday, in numbers the rep can trust: computed from the record, never written by a model. */
export type Yesterday = { calls: number; scored: number; averageScore: number | null; outcomes: Record<string, number> };

export function summariseYesterday(
  calls: Array<{ outcome: string | null }>,
  scores: Array<{ total: number | null }>,
): Yesterday {
  const outcomes: Record<string, number> = {};
  for (const c of calls) if (c.outcome) outcomes[c.outcome] = (outcomes[c.outcome] ?? 0) + 1;
  // A missing score is not a zero: Number(null) is 0, so nulls are dropped BEFORE converting.
  const vals = scores.filter((s) => s.total !== null && s.total !== undefined).map((s) => Number(s.total)).filter((n) => Number.isFinite(n));
  return {
    calls: calls.length,
    scored: vals.length,
    averageScore: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null,
    outcomes,
  };
}

/** The pipeline's three top tabs: Open (with its total), Closed Won, Closed Lost. */
export type ProspectStatus = "open" | "won" | "lost";
export function pipelineTotals(rows: Array<{ status: string; amount: number | string | null }>) {
  const t = { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } };
  for (const r of rows) {
    const k = (r.status === "won" || r.status === "lost" ? r.status : "open") as ProspectStatus;
    t[k].count += 1;
    const a = Number(r.amount);
    if (Number.isFinite(a)) t[k].amount += a;
  }
  return t;
}

export const realDate = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** The stored value for each kind — the shapes 0303's CHECKs and remote_prospects_current read. Null = refused. */
export type ProspectFact = "name" | "organization" | "stage" | "amount" | "next_call" | "source" | "close_date" | "forecast_category" | "region" | "product_line" | "deal_type" | "contract";
export function eventValue(kind: ProspectFact, value: unknown): Record<string, unknown> | null {
  // Revenue Phase 13b (0412): a forecast category with a reason from the fixed list (dealCategory.ts).
  if (kind === "forecast_category") return categoryValue(value);
  // 0476 (C-DEAL-13): one of the fixed deal types, or null to clear it.
  if (kind === "deal_type") return dealTypeEvent(value);
  // 0485 (C-DEAL-26): how far the deal's contract got, or null to clear it.
  if (kind === "contract") return contractEvent(value);
  if (kind === "name" || kind === "organization") return typeof value === "string" && value.trim() ? { text: value.trim() } : null;
  // Lead source (0313): 1-60 characters, like a stage name.
  // 0463 (C-FCST-05): a region or product line, 1-60 characters like a lead source.
  if (kind === "source" || kind === "region" || kind === "product_line") return typeof value === "string" && value.trim() && value.trim().length <= 60 ? { text: value.trim() } : null;
  if (kind === "amount") return typeof value === "number" && value >= 0 ? { amount: value } : null;
  if (kind === "next_call" || kind === "close_date") {
    if (value === null) return { date: null };
    // A real calendar date only (not 2026-02-31), so the nightly record (0413) never meets a date the column refuses.
    if (typeof value === "string") return realDate(value) ? { date: value } : null;
    // 0325: a next call may carry the rep's local time, { date, time: "HH:MM" } (a close date never does).
    if (kind === "next_call" && value && typeof value === "object") {
      const v = value as { date?: unknown; time?: unknown };
      if (typeof v.date !== "string" || !realDate(v.date)) return null;
      if (v.time === undefined || v.time === null || v.time === "") return { date: v.date };
      return typeof v.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time) ? { date: v.date, time: v.time } : null;
    }
    return null;
  }
  if (value && typeof value === "object") {
    const v = value as { status?: unknown; label?: unknown };
    if (v.status !== "open" && v.status !== "won" && v.status !== "lost") return null;
    return typeof v.label === "string" && v.label.trim() ? { status: v.status, label: v.label.trim().slice(0, 60) } : { status: v.status };
  }
  return null;
}


/**
 * The steps that take a task to Completed, walked on the Tasks module's OWN transition graph (TASK_STATUS_TRANSITIONS
 * — the single source; "To Do" cannot jump straight to "Completed"). A pipeline to-do's "Done" sends each step through
 * PATCH /api/tasks, so the server's check and the task's event trail see a normal, legal sequence. Empty = already
 * closed or no route.
 */
export function stepsToCompleted(status: string, graph: Record<string, string[]>): string[] {
  if (status === "Completed") return [];
  const prev = new Map<string, string>();
  const queue = [status];
  const seen = new Set([status]);
  while (queue.length) {
    const s = queue.shift()!;
    for (const n of graph[s] ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      prev.set(n, s);
      if (n === "Completed") {
        const path = ["Completed"];
        let c = s;
        while (c !== status) {
          path.unshift(c);
          c = prev.get(c)!;
        }
        return path;
      }
      queue.push(n);
    }
  }
  return [];
}

/**
 * The rep's calendar day as [start, end) ISO instants (Macro Mode → Today, /api/coach/remote/day). `offsetMin` is the
 * browser's Date.getTimezoneOffset(): minutes BEHIND UTC (Los Angeles +480, Manila −480), so local midnight is UTC
 * midnight PLUS the offset. Moved here from the route (2026-11-23) so it is tested. One known edge: on a daylight-saving
 * change day the day is 23 or 25 hours and this uses that morning's offset for both ends.
 */
export function dayBounds(day: string, offsetMin: number): [string, string] {
  const start = Date.parse(`${day}T00:00:00Z`) + offsetMin * 60_000;
  return [new Date(start).toISOString(), new Date(start + 86_400_000).toISOString()];
}

/** The calendar day before `day` (YYYY-MM-DD). Noon-based so no offset can move it across a date. */
export const prevDay = (day: string): string => new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** A browser time-zone offset from a query string: a whole number within ±14 h (840 min), else 0 (UTC). */
export function clampOffset(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= -840 && n <= 840 ? n : 0;
}
