/**
 * AI fields on deals (0470; Gong gap C-AI-09 "AI Data Extractor / AI Fields"). A company defines its own fields — a
 * question the AI answers from each deal's calls, typed as text, yes/no, number, date or one of a list of choices. The
 * AI's answer is evidence resting on cited transcript lines, never a guess; the rep (or their manager) confirms it.
 *
 * A field's value moves by the playbook note's rules (playbook.ts nextState, §2.2: one place decides): empty → ai_found
 * → set (a person's value) → validated. An AI answer never overwrites a person's value; it sits beside it as evidence.
 * Values are keyed by the field's stable id, and a value written as another type than the field has now is ignored.
 * Pure, so it is tested.
 */
import { realDate } from "../macroMode";
import { callsBlock, nextState, type CallLines, type Cite, type NoteAction, type NoteState } from "./playbook";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";
import { seqNumber } from "../seqNumber";

export const FIELD_TYPES = ["text", "yes_no", "number", "date", "choice"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const TYPE_WORD: Record<FieldType, string> = { text: "Text", yes_no: "Yes / no", number: "Number", date: "Date", choice: "One of a list" };
export type AiField = { id: string; name: string; question: string; type: FieldType; options?: string[] };
export type FieldValue = { text: string } | { yes: boolean } | { number: number } | { date: string } | { choice: string };

export const MAX_FIELDS = 10;
export const MAX_OPTIONS = 12;
export const ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** A new field's id: from its name, then a random tail, so two fields named alike never share one. */
export function newFieldId(name: string, rand: () => string = () => Math.random().toString(36).slice(2, 8)): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "field";
  return `${base}-${rand()}`.slice(0, 40);
}

/**
 * A company's list, checked — rss_valid_ai_fields (0470) mirrored term for term, with words for the person editing it.
 * A field without an id gets a new one (newFieldId); an id is kept, so a renamed field keeps its answers.
 */
export function parseFieldList(raw: unknown, mint: (name: string) => string = (n) => newFieldId(n)): { ok: true; fields: AiField[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "Add at least one field." };
  if (raw.length > MAX_FIELDS) return { ok: false, error: `A company has at most ${MAX_FIELDS} AI fields.` };
  const out: AiField[] = [];
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim() : "";
    const question = typeof o.question === "string" ? o.question.trim() : "";
    const type = o.type as FieldType;
    if (!name || name.length > 40) return { ok: false, error: `Field ${i + 1} needs a name of 1–40 characters.` };
    if (!question || question.length > 300) return { ok: false, error: `“${name}” needs a question of 1–300 characters.` };
    if (!(FIELD_TYPES as readonly string[]).includes(type)) return { ok: false, error: `“${name}” needs a type.` };
    const id = typeof o.id === "string" && o.id ? o.id : mint(name);
    if (!ID_RE.test(id)) return { ok: false, error: `“${name}” has an id that isn't valid.` };
    if (out.some((f) => f.id === id)) return { ok: false, error: `Two fields share the id “${id}”.` };
    const f: AiField = { id, name, question, type };
    if (type === "choice") {
      const opts = (Array.isArray(o.options) ? o.options : []).map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean);
      if (opts.length < 2 || opts.length > MAX_OPTIONS) return { ok: false, error: `“${name}” needs 2–${MAX_OPTIONS} choices.` };
      if (opts.some((x) => x.length > 40)) return { ok: false, error: `Each choice of “${name}” is at most 40 characters.` };
      if (new Set(opts.map((x) => x.toLowerCase())).size !== opts.length) return { ok: false, error: `“${name}” lists a choice twice.` };
      f.options = opts;
    }
    out.push(f);
  }
  return { ok: true, fields: out };
}

/**
 * A raw value → the stored shape for the field's type, or null. Used for a person's value (strict) and the AI's answer
 * (a little forgiving: "yes"/"no" for a yes/no, "12,500" for a number, a choice in any case). A choice must be on the
 * field's list now; the stored choice is the list's own spelling.
 */
export function coerceValue(f: AiField, raw: unknown): FieldValue | null {
  if (raw === null || raw === undefined) return null;
  switch (f.type) {
    case "text": {
      const t = typeof raw === "string" ? raw.trim().slice(0, 500) : "";
      return t ? { text: t } : null;
    }
    case "yes_no": {
      if (typeof raw === "boolean") return { yes: raw };
      const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      return s === "yes" || s === "true" ? { yes: true } : s === "no" || s === "false" ? { yes: false } : null;
    }
    case "number": {
      const n = typeof raw === "number" ? raw : typeof raw === "string" && /^-?[\d,]+(\.\d+)?$/.test(raw.trim()) ? Number(raw.trim().replace(/,/g, "")) : NaN;
      return Number.isFinite(n) && Math.abs(n) <= 1e15 ? { number: n } : null;
    }
    case "date": {
      const s = typeof raw === "string" ? raw.trim().slice(0, 10) : "";
      return realDate(s) ? { date: s } : null;
    }
    case "choice": {
      const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      const hit = (f.options ?? []).find((o) => o.toLowerCase() === s);
      return hit ? { choice: hit } : null;
    }
  }
}

/** A value in words, for the panel and the board. */
export function valueWord(v: FieldValue | null): string {
  if (!v) return "";
  if ("text" in v) return v.text;
  if ("yes" in v) return v.yes ? "Yes" : "No";
  if ("number" in v) return v.number.toLocaleString();
  if ("date" in v) return v.date;
  return v.choice;
}

// ── Replay ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export type FieldEvent = { fieldId: string; fieldType: FieldType; action: NoteAction; value: FieldValue | null; cites: Cite[] | null; actorId: string; at: string };
export type AiAnswer = { value: FieldValue; cites: Cite[] };
export type FieldView = { fieldId: string; state: NoteState; value: FieldValue | null; ai: AiAnswer | null; validatedBy: string | null; at: string | null; offList?: boolean };

/**
 * Replay a deal's field events (oldest first) into each field's current value, for the fields on the list now. An
 * event not allowed from the state it lands on, of a field not on the list, or of another type than the field has now
 * is ignored. A choice no longer on the list is kept and marked offList (it was a real answer when given).
 */
export function replayFields(events: FieldEvent[], fields: AiField[]): FieldView[] {
  const byId = new Map(fields.map((f) => [f.id, { f, v: { fieldId: f.id, state: "empty" as NoteState, value: null, ai: null, validatedBy: null, at: null } as FieldView }]));
  for (const e of events) {
    const slot = byId.get(e.fieldId);
    if (!slot || slot.f.type !== e.fieldType) continue;
    const v = slot.v;
    const next = nextState(v.state, e.action);
    if (!next) continue;
    v.state = next;
    v.at = e.at;
    if (e.action === "ai_suggest") v.ai = e.value ? { value: e.value, cites: e.cites ?? [] } : null;
    else if (e.action === "write") {
      v.value = e.value;
      v.validatedBy = null;
    } else if (e.action === "validate") v.validatedBy = e.actorId;
    else if (e.action === "clear") {
      v.value = null;
      v.ai = null;
      v.validatedBy = null;
    }
  }
  return fields.map((f) => {
    const v = byId.get(f.id)!.v;
    const off = (x: FieldValue | null) => f.type === "choice" && !!x && "choice" in x && !(f.options ?? []).includes(x.choice);
    return off(v.value) || off(v.ai?.value ?? null) ? { ...v, offList: true } : v;
  });
}

/** The views with every AI answer dropped that cites a call in `hidden` (a hide applies to what the AI read). Pure. */
export function withoutHiddenAnswers(views: FieldView[], hidden: Set<string>): FieldView[] {
  if (!hidden.size) return views;
  return views.map((v) => (v.ai && v.ai.cites.some((c) => hidden.has(c.sessionId)) ? { ...v, ai: null } : v));
}

// ── The extractor ──────────────────────────────────────────────────────────────────────────────────────────────────
export const AI_FIELDS_SYSTEM = `You fill in a sales team's own deal fields, using only the transcripts of the deal's calls. Answer as JSON only.

Return exactly: {"fields": [{"n": <field number>, "value": <the answer>, "cites": [{"call": <call number>, "seq": <line number>}]}]}

- For every field, in order, give the value in the field's type:
  text: at most 2 plain sentences · yes_no: true or false · number: a plain number, no units or currency signs ·
  date: "YYYY-MM-DD" · choice: exactly one of the listed choices, spelled as listed.
- "cites" lists each transcript line the value rests on: the call's number (C1, C2, ... as given) and the line's
  [number]. A value with no line is not an answer.
- If the calls don't show the answer, return "value": null and "cites": [] for that field. Never guess, assume, infer
  from silence or invent. A yes/no is "false" only when a line says so; when nobody said, it is null.
- No preamble.`;

const TYPE_HINT: Record<FieldType, string> = { text: "text", yes_no: "yes_no", number: "number", date: "date (YYYY-MM-DD)", choice: "choice" };

/** The fields and the calls, as the model sees them. */
export function fieldsPrompt(fields: AiField[], calls: CallLines[], numbered: (lines: CallLines["lines"]) => string): string {
  const fs = fields.map((f, i) => `${i + 1}. ${f.name} [${TYPE_HINT[f.type]}${f.type === "choice" ? `: ${(f.options ?? []).join(" | ")}` : ""}]: ${f.question}`).join("\n");
  return `Fields:\n${fs}\n\nCalls:\n${callsBlock(calls, numbered)}`;
}

/**
 * The model's JSON → one answer per field, each in the field's type and resting on lines that exist on the calls
 * given; null for a field it didn't answer. Returns null when the reply isn't a usable list at all (cut off, not JSON,
 * empty): a failed read, never "nothing found", and nothing is stored.
 */
export function parseFields(raw: string, fields: AiField[], calls: CallLines[]): Array<AiAnswer | null> | null {
  let items: unknown[];
  try {
    const j = parseJsonReply(raw) as { fields?: unknown };
    if (!Array.isArray(j?.fields) || j.fields.length === 0) return null;
    items = j.fields;
  } catch {
    return null;
  }
  const lineAt = calls.map((c) => new Map(c.lines.map((l) => [l.seq, l.atMs])));
  const byN = new Map<number, AiAnswer | null>();
  for (const x of items) {
    if (!x || typeof x !== "object") continue;
    const o = x as { n?: unknown; value?: unknown; cites?: unknown };
    const n = seqNumber(o.n);
    if (!Number.isInteger(n) || n < 1 || n > fields.length || byN.has(n)) continue;
    const value = coerceValue(fields[n - 1]!, o.value);
    const cites: Cite[] = [];
    for (const c of Array.isArray(o.cites) ? o.cites : []) {
      const callN = seqNumber(String((c as { call?: unknown })?.call ?? "").replace(/^C/i, ""));
      const seq = seqNumber((c as { seq?: unknown })?.seq);
      const call = calls[callN - 1];
      if (!call || !Number.isInteger(seq) || !lineAt[callN - 1]!.has(seq)) continue;
      if (!cites.some((k) => k.sessionId === call.sessionId && k.seq === seq)) cites.push({ sessionId: call.sessionId, seq, atMs: lineAt[callN - 1]!.get(seq) ?? null });
    }
    byN.set(n, value && cites.length ? { value, cites: cites.slice(0, 6) } : null);
  }
  return fields.map((_, i) => byN.get(i + 1) ?? null);
}

/** Two values the same (an AI answer the field already has, unchanged, isn't stored again). */
export function sameValue(a: FieldValue | null, b: FieldValue | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ── The Board ──────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * One deal's field on the Board: the value shown (a person's, else the AI's answer, marked fromAi) and the key a filter
 * matches on. The key never carries a customer's words: a yes/no is "yes"/"no", a choice is "c:" + the company's own
 * choice, anything else is "(set)" — so a saved view stores no text from a call.
 */
export type BoardCell = { word: string; key: string; fromAi: boolean; validated: boolean };
export const FILTER_KEY = /^(\(set\)|\(none\)|yes|no|c:.{1,40})$/;

export function boardCell(f: AiField, v: FieldView): BoardCell | null {
  const shown = v.value ?? v.ai?.value ?? null;
  if (!shown) return null;
  const key = "yes" in shown ? (shown.yes ? "yes" : "no") : "choice" in shown ? `c:${shown.choice.toLowerCase()}` : "(set)";
  const word = valueWord(shown);
  return { word: word.length > 60 ? `${word.slice(0, 59)}…` : word, key, fromAi: !v.value, validated: v.state === "validated" };
}

/** Whether a deal's cell matches a filter key: "(none)" = no value, "(set)" = any value, else the key itself. */
export function aiFieldMatches(cell: BoardCell | undefined, want: string): boolean {
  if (want === "(none)") return !cell;
  if (want === "(set)") return !!cell;
  return cell?.key === want;
}

/** The filter's choices for a field, in words. */
export function filterChoices(f: AiField): Array<{ key: string; word: string }> {
  const base = f.type === "yes_no" ? [{ key: "yes", word: "Yes" }, { key: "no", word: "No" }] : f.type === "choice" ? (f.options ?? []).map((o) => ({ key: `c:${o.toLowerCase()}`, word: o })) : [];
  return [{ key: "(set)", word: "Has a value" }, ...base, { key: "(none)", word: "No value" }];
}

/**
 * 0566 (review 2026-12-20): the events replayFields still needs, by the rule deal_ai_field_values_live applies in SQL —
 * per field and type, after the last clear: the last write, the first validate after it, and the last AI answer.
 * (A clear the replay ignores lands only on an empty field, so starting after it changes nothing.) Replaying these, in
 * their order, gives the same values as replaying everything. Pure. The board reads the view; this mirror is what the
 * random-history test holds the view's rule to.
 */
export function liveEvents(events: FieldEvent[]): FieldEvent[] {
  const groups = new Map<string, number[]>();
  events.forEach((e, i) => {
    const k = `${e.fieldId}\u0000${e.fieldType}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(i);
  });
  const keep = new Set<number>();
  for (const idx of groups.values()) {
    let c = -1;
    let w = -1;
    let ai = -1;
    for (const i of idx) {
      const a = events[i]!.action;
      if (a === "clear") {
        c = i;
        w = -1;
        ai = -1;
      } else if (a === "write") w = i;
      else if (a === "ai_suggest") ai = i;
    }
    if (w >= 0) {
      keep.add(w);
      const v = idx.find((i) => i > w && events[i]!.action === "validate");
      if (v !== undefined) keep.add(v);
    }
    if (ai > c) keep.add(ai);
  }
  return events.filter((_, i) => keep.has(i));
}
