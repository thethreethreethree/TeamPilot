import { applyCorrections, type Correction } from "./vocabulary";
import { redactTerms } from "./redact";

/**
 * Re-applying the company's "heard as" corrections to past calls (2026-11-26; F8.9; founder picker: "On request, with a
 * count"). Pure: given each call's CURRENT lines, which lines would change — by the same applyCorrections rule new lines
 * go through, so a past call ends up exactly as if it had been heard today. That includes the company's custom redaction
 * terms (0474), removed again after the corrections as salesCoach.ts does: a correction must not put a listed term back
 * (review 2026-12-13). Only a line a correction changes is touched; a line no correction changes stays as stored.
 */
/**
 * Calls fixed per click. Each fixed call's AI reads are redone after the response, inside the route's 300 s budget
 * (review 2026-11-26): 50 one after another could run out of time and leave calls corrected but without new notes —
 * and a corrected call no longer shows as "would change", so it would never be retried. 5 at a time, in parallel.
 */
export const APPLY_BATCH = 5;

export type Line = { session_id: string; seq: number; text: string };
export type CallChange = { sessionId: string; texts: Record<string, string> };

export function planReapply(lines: Line[], corrections: Correction[], terms: readonly string[]): CallChange[] {
  if (!corrections.length) return [];
  const by = new Map<string, Record<string, string>>();
  for (const l of lines) {
    const corrected = applyCorrections(l.text, corrections);
    if (corrected === l.text) continue;
    const next = redactTerms(corrected, terms);
    if (next === l.text) continue;
    const k = String(l.session_id);
    by.set(k, { ...(by.get(k) ?? {}), [String(l.seq)]: next });
  }
  return [...by].map(([sessionId, texts]) => ({ sessionId, texts }));
}
