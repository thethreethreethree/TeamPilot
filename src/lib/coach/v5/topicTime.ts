import { seqNumber } from "@/lib/coach/remote/seqNumber";
/**
 * Time per topic (RSS Phase 23, 2026-12-05; Gong F10.11 "time per topic"; founder picker "Add to the existing read").
 * The per-call intel read (salesIntel.ts) already names a call's topics; it now also gives, for each topic, the ranges of
 * numbered transcript lines where that topic was being discussed. This file turns those ranges into each topic's time on
 * the call. Pure: no AI, no database.
 *
 * Honesty rules: a range is kept only when its topic is one of the read's own topics and its lines exist, in order; a bad
 * range is dropped, never guessed, and never affects the topics or competitors. A line's time is the gap to the next line,
 * capped (a long silence is not a topic); a topic with an untimed line gets no minutes (null) — its share of the call's
 * lines still stands.
 */

/** Ranges kept per read at most (bounds pathological output). */
export const MAX_SPANS = 40;
/** One line counts for at most this long: a pause between lines is not time spent on the topic. */
export const LINE_CAP_MS = 90_000;

export type TopicSpan = { topic: string; from: number; to: number }; // 0-based line indexes, inclusive
export type TopicTime = { topic: string; lines: number; share: number; ms: number | null };

/** The read's topic_spans, checked against its topics and the call's line count (lines numbered from 1 in the prompt). */
export function parseTopicSpans(raw: unknown, topics: string[], lineCount: number): TopicSpan[] {
  if (!Array.isArray(raw) || lineCount <= 0) return [];
  const byKey = new Map(topics.map((t) => [t.trim().toLowerCase(), t]));
  const out: TopicSpan[] = [];
  for (const s of raw) {
    if (out.length >= MAX_SPANS) break;
    if (!s || typeof s !== "object") continue;
    const x = s as { topic?: unknown; from?: unknown; to?: unknown };
    const topic = typeof x.topic === "string" ? byKey.get(x.topic.trim().toLowerCase()) : undefined;
    const from = seqNumber(x.from);
    const to = seqNumber(x.to);
    if (!topic || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > lineCount) continue;
    out.push({ topic, from: from - 1, to: to - 1 });
  }
  return out;
}

/**
 * Each topic's lines, share of the call's lines, and time. `spokenAt` per line (ISO or null), in transcript order. A line
 * covered by two ranges of the same topic counts once. Topics come out in the read's order; a topic with no range is left
 * out (it has no time to give). Pure.
 */
export function topicTime(spans: TopicSpan[], spokenAt: Array<string | null>, topics: string[]): TopicTime[] {
  const n = spokenAt.length;
  if (!n || !spans.length) return [];
  const at = spokenAt.map((s) => (s ? Date.parse(s) : NaN));
  const lineMs = (i: number): number | null => {
    if (!Number.isFinite(at[i]!)) return null;
    if (i === n - 1) return 0; // the last line's length is unknown: counted as no time rather than guessed
    const next = at[i + 1]!;
    if (!Number.isFinite(next)) return null;
    return Math.min(Math.max(next - at[i]!, 0), LINE_CAP_MS);
  };
  const out: TopicTime[] = [];
  for (const topic of topics) {
    const covered = new Set<number>();
    for (const s of spans) if (s.topic === topic) for (let i = s.from; i <= s.to && i < n; i++) covered.add(i);
    if (!covered.size) continue;
    let ms: number | null = 0;
    for (const i of covered) {
      const d = lineMs(i);
      if (d === null) {
        ms = null;
        break;
      }
      ms += d;
    }
    out.push({ topic, lines: covered.size, share: covered.size / n, ms });
  }
  return out;
}
