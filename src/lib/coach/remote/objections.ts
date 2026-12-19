/**
 * The objection tracker (RSS Phase 18, 0421; founder "Macro Mode Off.pdf" p.5: "Add a Objection Tracker, what objections
 * are being said during the calls. Which ones are tripping the sales rep over. So they know which objections they need
 * work on"; picker "AI read per call"). Pure: the types, the prompt, the strict reader of the answer, the summary.
 *
 * One AI read per call lists the CUSTOMER's objections, each as one fixed type, with the line it was said on and whether
 * the rep handled it. Nothing the model writes is stored as words — only a type, a line number and a yes/no — so a bad
 * answer can't put text anywhere, and an answer naming a line that isn't a customer line is dropped.
 */
export const OBJECTION_TYPES = ["price", "timing", "has_provider", "think_about_it", "not_decision_maker", "no_need", "trust", "other"] as const;
export type ObjectionType = (typeof OBJECTION_TYPES)[number];

export const OBJECTION_LABEL: Record<ObjectionType, string> = {
  price: "Price",
  timing: "Timing",
  has_provider: "Already has a provider",
  think_about_it: "Needs to think about it",
  not_decision_maker: "Not the decision maker",
  no_need: "No need",
  trust: "Trust or risk",
  other: "Other",
};

/** Most objections one call can record — a cap, so a runaway answer can't flood the table. */
export const MAX_PER_CALL = 15;

export const OBJECTION_SYSTEM = `You read a sales call transcript and list the CUSTOMER's objections: moments where the customer pushes back on buying or moving forward.

Each objection gets exactly one type:
- price: cost, budget, too expensive, cheaper elsewhere
- timing: not now, later, bad time, wait until a date
- has_provider: already has a provider or contract, happy with current service
- think_about_it: needs to think, talk to someone, will get back to you
- not_decision_maker: someone else decides or must approve
- no_need: doesn't need it, doesn't see the value
- trust: doubts, risk, bad past experience, skepticism about claims
- other: a real objection that fits none of the above

For each one give the line number where the customer raised it, and whether the rep HANDLED it: true when the rep answered it and the customer accepted the answer or moved forward; false when the rep ignored it, dropped it, argued, or the customer was left unconvinced.

Count only real objections the customer said, not questions asked out of interest, and not anything the rep said. If there are none, return an empty list.

Answer with JSON only: {"objections":[{"type":"price","line":12,"handled":true}]}`;

export type Line = { seq: number; speaker: "rep" | "customer" | "unknown"; text: string };

/** The transcript as the model sees it: one line per segment, numbered by its seq, labelled REP or CUSTOMER. */
export function objectionPrompt(lines: Line[]): string {
  return lines.map((l) => `${l.seq} ${l.speaker === "rep" ? "REP" : l.speaker === "customer" ? "CUSTOMER" : "SPEAKER"}: ${l.text.slice(0, 500)}`).join("\n");
}

/**
 * The model's answer, kept only where every part checks out: a known type, a line that exists and isn't the rep's, and a
 * boolean. Each (type, line) once; at most MAX_PER_CALL. Null when the answer isn't readable JSON of the right shape —
 * the caller records the read as unusable, never as "no objections".
 */
export function parseObjections(text: string, lines: Line[]): Array<{ category: ObjectionType; seq: number; handled: boolean }> | null {
  let j: unknown;
  try {
    j = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  const list = (j as { objections?: unknown })?.objections;
  if (!Array.isArray(list)) return null;
  const speakerOf = new Map(lines.map((l) => [l.seq, l.speaker]));
  const seen = new Set<string>();
  const out: Array<{ category: ObjectionType; seq: number; handled: boolean }> = [];
  for (const o of list) {
    const x = o as { type?: unknown; line?: unknown; handled?: unknown };
    if (typeof x.type !== "string" || !(OBJECTION_TYPES as readonly string[]).includes(x.type)) continue;
    if (typeof x.line !== "number" || !Number.isInteger(x.line) || !speakerOf.has(x.line) || speakerOf.get(x.line) === "rep") continue;
    if (typeof x.handled !== "boolean") continue;
    const key = `${x.type}|${x.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ category: x.type as ObjectionType, seq: x.line, handled: x.handled });
    if (out.length >= MAX_PER_CALL) break;
  }
  return out;
}

export type ObjectionRow = { session_id: string; rep_id: string; transcript_version: number; category: string; seq: number; handled: boolean };
export type ReadRow = { session_id: string; transcript_version: number; status: string };

/**
 * Which objection rows count (the ONE rule; the tracker and the call page both read it): each call's newest read version,
 * only when that read is 'read' (an 'unusable' read counts as not read), each (call, version, type, line) once whatever
 * duplicates a past race left (0422), known types only. Pure.
 */
export function currentObjections(reads: ReadRow[], objections: ObjectionRow[]): { newest: Map<string, ReadRow>; usable: Map<string, ReadRow>; rows: ObjectionRow[] } {
  const newest = new Map<string, ReadRow>();
  for (const r of reads) {
    const had = newest.get(r.session_id);
    if (!had || r.transcript_version > had.transcript_version) newest.set(r.session_id, r);
  }
  const usable = new Map([...newest].filter(([, r]) => r.status === "read"));
  const once = new Set<string>();
  const rows: ObjectionRow[] = [];
  for (const o of objections) {
    const k = `${o.session_id}|${o.transcript_version}|${o.category}|${o.seq}`;
    if (once.has(k)) continue;
    once.add(k);
    const r = usable.get(o.session_id);
    if (!r || o.transcript_version !== r.transcript_version) continue;
    if (!(OBJECTION_TYPES as readonly string[]).includes(o.category)) continue;
    rows.push(o);
  }
  return { newest, usable, rows };
}

/**
 * The tracker: per type, how many calls it came up on, how many times, how many handled, the handled rate — weakest first
 * (lowest handled rate, then most raised), so the top rows are what to work on. Counts only each call's newest read
 * version; a call read as 'unusable' is counted as not read. `examples`: up to 5 times it wasn't handled, newest calls
 * first, to open at the line. `said` (Coaching mode edits PDF, 2026-12-20: "add the specific objection … what is the
 * customer exactly saying"): up to SAID_PER_TYPE of its latest times, handled or not, so the route can show the
 * customer's own line for each; `missed` is raised − handled, the count the PDF asks for beside the handled one.
 */
export const SAID_PER_TYPE = 8;
export function objectionSummary(
  reads: ReadRow[],
  objections: ObjectionRow[],
  startedAt: Map<string, string>,
): {
  callsRead: number;
  callsUnusable: number;
  types: Array<{ type: ObjectionType; label: string; calls: number; raised: number; handled: number; missed: number; rate: number | null; examples: Array<{ sessionId: string; seq: number }>; said: Array<{ sessionId: string; seq: number; handled: boolean }> }>;
} {
  const { newest, usable, rows } = currentObjections(reads, objections);
  const agg = new Map<ObjectionType, { calls: Set<string>; raised: number; handled: number; misses: Array<{ sessionId: string; seq: number }>; all: Array<{ sessionId: string; seq: number; handled: boolean }> }>();
  for (const o of rows) {
    const t = o.category as ObjectionType;
    const a = agg.get(t) ?? { calls: new Set<string>(), raised: 0, handled: 0, misses: [], all: [] };
    a.calls.add(o.session_id);
    a.raised += 1;
    if (o.handled) a.handled += 1;
    else a.misses.push({ sessionId: o.session_id, seq: o.seq });
    a.all.push({ sessionId: o.session_id, seq: o.seq, handled: o.handled });
    agg.set(t, a);
  }
  const newestFirst = (x: { sessionId: string; seq: number }, y: { sessionId: string; seq: number }) =>
    (startedAt.get(y.sessionId) ?? "").localeCompare(startedAt.get(x.sessionId) ?? "") || x.seq - y.seq;
  const types = [...agg].map(([type, a]) => ({
    type,
    label: OBJECTION_LABEL[type],
    calls: a.calls.size,
    raised: a.raised,
    handled: a.handled,
    missed: a.raised - a.handled,
    rate: a.raised ? a.handled / a.raised : null,
    examples: a.misses.sort(newestFirst).slice(0, 5),
    said: a.all.sort(newestFirst).slice(0, SAID_PER_TYPE),
  }));
  types.sort((x, y) => (x.rate ?? 1) - (y.rate ?? 1) || y.raised - x.raised || x.label.localeCompare(y.label));
  return { callsRead: usable.size, callsUnusable: newest.size - usable.size, types };
}

/**
 * C-DEAL-24 (Gong "unaddressed objections" warning): each deal's objections that weren't handled, with when the call
 * was, from the counted rows only (currentObjections). A call linked to two deals counts for both. Pure.
 */
export function unhandledByDeal(
  links: Array<{ prospect_id: string; session_id: string }>,
  startedAt: Map<string, string>,
  current: ObjectionRow[],
): Map<string, Array<{ category: ObjectionType; at: string }>> {
  const missed = new Map<string, Array<{ category: ObjectionType; at: string }>>();
  for (const o of current) {
    if (o.handled) continue;
    const at = startedAt.get(o.session_id);
    if (!at) continue;
    missed.set(o.session_id, [...(missed.get(o.session_id) ?? []), { category: o.category as ObjectionType, at }]);
  }
  const out = new Map<string, Array<{ category: ObjectionType; at: string }>>();
  for (const l of links) {
    const m = missed.get(String(l.session_id));
    if (m) out.set(String(l.prospect_id), [...(out.get(String(l.prospect_id)) ?? []), ...m]);
  }
  return out;
}
