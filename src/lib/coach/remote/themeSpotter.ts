/**
 * Theme Spotter (RSS Phase 19b, 0424; Gong ledger F14.1/F14.2/F14.5; founder picker "Trackers & themes"). Pure: the
 * prompt, the transcript excerpt, and the strict reader of the model's answer.
 *
 * A manager asks a question over a set of calls ("Why do customers hesitate on price?"). One AI read of the customer's
 * side of up to MAX_CALLS calls returns themes, each with sub-themes and quotes. A QUOTE IS STORED AS A REFERENCE (call,
 * line) — never as text — and is read back live from the transcript the viewer may open: an erased call's words are gone
 * from the transcript, so there is no second copy to erase (§3.1.1), and a viewer sees only quotes from calls they can
 * open (F14.5). Theme titles and summaries are the model's own words, told never to name a person or quote.
 */
export const MAX_CALLS = 60;
export const MAX_LINES_PER_CALL = 40;
export const MAX_CHARS_PER_LINE = 300;
export const MAX_THEMES = 8;
export const MAX_SUBTHEMES = 4;
export const MAX_QUOTES = 6;

export type CallLines = { ref: number; lines: Array<{ seq: number; text: string }> };
export type QuoteRef = { call: number; seq: number };
/** `calls` (C-CS-03, 2026-12-13): every call number where customers raised the theme — how common it is, not only the
 *  quoted few. Absent on analyses read before then (no count is shown for them). */
export type Theme = { title: string; summary: string; quotes: QuoteRef[]; subthemes: Array<{ title: string; quotes: QuoteRef[] }>; calls?: number[] };

export const THEME_SYSTEM = `You read what CUSTOMERS said on a set of sales calls and answer the manager's question by grouping it into themes.

Rules:
- Use only what the customers said in the excerpts. If the calls don't answer the question, return an empty list.
- At most ${MAX_THEMES} themes, most common first. Each theme: a short title (under 60 characters), a one- or two-sentence
  summary of what customers said, up to ${MAX_SUBTHEMES} sub-themes (short titles), up to ${MAX_QUOTES} supporting lines, and
  "calls": the number of EVERY call where a customer raised this theme (not only the quoted ones).
- A supporting line is given as its call number and line number exactly as shown, e.g. {"call":3,"seq":41}. Never copy the words.
- Titles and summaries never name a person, a company, a place or a number from a call, and never quote.

Answer with JSON only:
{"themes":[{"title":"...","summary":"...","calls":[1,2,5],"quotes":[{"call":1,"seq":12}],"subthemes":[{"title":"...","quotes":[{"call":2,"seq":7}]}]}]}`;

/** The calls as the model sees them: numbered, customer lines only, each with its seq. */
export function themePrompt(question: string, calls: CallLines[]): string {
  const body = calls
    .map((c) => `CALL ${c.ref}\n` + c.lines.slice(0, MAX_LINES_PER_CALL).map((l) => `${l.seq}: ${l.text.slice(0, MAX_CHARS_PER_LINE)}`).join("\n"))
    .join("\n\n");
  return `QUESTION: ${question.trim()}\n\n${body}`;
}

const cleanText = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

/**
 * The model's answer, kept only where it checks out: quotes must point at a line that was in the excerpt (call + seq),
 * each at most once per theme; empty themes are dropped. Null when the answer isn't readable JSON of the right shape —
 * the caller records the run as unusable, never as "no themes".
 */
export function parseThemes(text: string, calls: CallLines[]): Theme[] | null {
  let j: unknown;
  try {
    j = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  const list = (j as { themes?: unknown })?.themes;
  if (!Array.isArray(list)) return null;
  const known = new Set(calls.flatMap((c) => c.lines.slice(0, MAX_LINES_PER_CALL).map((l) => `${c.ref}|${l.seq}`)));
  const refsKnown = new Set(calls.map((c) => c.ref));
  const refs = (v: unknown): QuoteRef[] => {
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    const out: QuoteRef[] = [];
    for (const q of v) {
      const x = q as { call?: unknown; seq?: unknown };
      if (!Number.isInteger(x.call) || !Number.isInteger(x.seq)) continue;
      const k = `${x.call}|${x.seq}`;
      if (!known.has(k) || seen.has(k)) continue;
      seen.add(k);
      out.push({ call: x.call as number, seq: x.seq as number });
      if (out.length >= MAX_QUOTES) break;
    }
    return out;
  };
  const out: Theme[] = [];
  for (const t of list) {
    const x = t as { title?: unknown; summary?: unknown; quotes?: unknown; subthemes?: unknown; calls?: unknown };
    const title = cleanText(x.title, 80);
    const summary = cleanText(x.summary, 400);
    if (!title || !summary) continue;
    const subthemes = (Array.isArray(x.subthemes) ? x.subthemes : [])
      .map((s) => ({ title: cleanText((s as { title?: unknown }).title, 80), quotes: refs((s as { quotes?: unknown }).quotes) }))
      .filter((s): s is { title: string; quotes: QuoteRef[] } => !!s.title)
      .slice(0, MAX_SUBTHEMES);
    const quotes = refs(x.quotes);
    if (!quotes.length && !subthemes.some((s) => s.quotes.length)) continue; // a theme with no evidence isn't shown
    // The calls it came up on: only call numbers that were in the excerpt, each once, and every call a quote is from.
    const named = (Array.isArray(x.calls) ? x.calls : []).filter((n): n is number => Number.isInteger(n) && refsKnown.has(n as number));
    const calls = [...new Set([...named, ...quotes.map((q) => q.call), ...subthemes.flatMap((st) => st.quotes.map((q) => q.call))])].sort((a, b) => a - b);
    out.push({ title, summary, quotes, subthemes, calls });
    if (out.length >= MAX_THEMES) break;
  }
  return out;
}

/**
 * Turn a theme into a smart tracker (F14.4) — the starting name and example sentences the manager sees, and may edit,
 * before saving. Built ONLY from the theme's title, summary and sub-theme titles (the model's own words, told never to
 * name or quote anyone) — never from the supporting lines: a tracker's examples are a stored copy that erasure doesn't
 * reach (§3.1.1), so a customer's words must not become one. Examples obey cleanExamples (5–200 chars, up to 10).
 */
export function themeTrackerDraft(t: { title: string; summary: string; subthemes: Array<{ title: string }> }): { name: string; examples: string[] } {
  const name = t.title.replace(/\s+/g, " ").trim().slice(0, 60);
  const sentences = t.summary
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim());
  const pool = [...sentences, ...t.subthemes.map((s) => s.title.replace(/\s+/g, " ").trim())];
  const seen = new Set<string>();
  const examples: string[] = [];
  for (const raw of pool) {
    const e = raw.length > 200 ? `${raw.slice(0, 199).replace(/\s+\S*$/, "")}…` : raw;
    const k = e.toLowerCase();
    if (e.length < 5 || seen.has(k)) continue;
    seen.add(k);
    examples.push(e);
    if (examples.length >= 10) break;
  }
  return { name, examples };
}
