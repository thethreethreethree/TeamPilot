/**
 * The skills scorecard's one-line AI breakdowns depend only on the six scores (label and whole-number score), so
 * the same scores always ask the same question. Before, every open of a rep's skills (their own Analytics, a
 * manager's Team view, each Try again) paid for a new breakdown even when nothing had been scored since (sweep
 * 2026-12-26). This keeps each company's last answers for a day, per server instance, keyed by the exact score
 * list: a new scored call changes a score, which changes the key, so a stale line is never shown for new scores.
 *
 * Only a parsed, non-empty answer is kept. A suppressed run, a failure or an answer with no usable line is not, so
 * the next open asks again instead of serving the honest fallback forever.
 */

export const BREAKDOWN_TTL_MS = 24 * 60 * 60 * 1000;
export const BREAKDOWN_CACHE_MAX = 500;

type Entry = { lines: Map<string, string>; at: number };
const cache = new Map<string, Entry>();

const keyOf = (companyId: string, scoreList: string) => `${companyId}\u0000${scoreList}`;

/**
 * Returns the lines for this company and score list, calling `ask` only when none are kept or they are older than
 * a day. `ask` resolves to the parsed lines, or null when the run was suppressed; it may throw.
 */
export async function cachedBreakdownLines(
  companyId: string,
  scoreList: string,
  ask: () => Promise<Map<string, string> | null>,
  now: () => number = Date.now,
): Promise<Map<string, string> | null> {
  const key = keyOf(companyId, scoreList);
  const hit = cache.get(key);
  if (hit && now() - hit.at < BREAKDOWN_TTL_MS) {
    // Most recently used goes last, so the oldest is the one dropped when full.
    cache.delete(key);
    cache.set(key, hit);
    return new Map(hit.lines);
  }
  if (hit) cache.delete(key);
  const lines = await ask();
  if (lines && lines.size > 0) {
    cache.set(key, { lines: new Map(lines), at: now() });
    while (cache.size > BREAKDOWN_CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
  return lines;
}

/** Tests only. */
export function clearBreakdownCache(): void {
  cache.clear();
}
