import { DEFAULT_OUTCOMES, type Outcome } from "./flows";

/**
 * C-ENG-21 (Gong "AI best time to call"): when this team's calls connect, from its own logged call outcomes — never a
 * general industry rule, which would claim to know a team it hasn't seen (§3.4). Each call with a known outcome is placed
 * by the day and time it was logged, in the company's time zone, and a time is recommended only once it has MIN_CALLS
 * calls behind it; with fewer it says so instead of guessing. Pure.
 */
export const MIN_CALLS = 5;
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const BANDS = [
  { label: "8–11am", from: 8, to: 11 },
  { label: "11am–2pm", from: 11, to: 14 },
  { label: "2–5pm", from: 14, to: 17 },
  { label: "5–8pm", from: 17, to: 20 },
] as const;
export type Cell = { day: number; band: number; calls: number; connected: number; rate: number | null };
export type BestTimes = { cells: Cell[]; best: Cell[]; calls: number; outside: number };

/** Day (0 = Monday) and band (null outside 8am–8pm) of a moment in a time zone. An unknown zone falls back to UTC. */
export function slotOf(iso: string, timeZone: string): { day: number; band: number | null } | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date(ms));
  } catch {
    parts = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date(ms));
  }
  const day = DAYS.indexOf((parts.find((p) => p.type === "weekday")?.value ?? "") as (typeof DAYS)[number]);
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  if (day < 0 || !Number.isFinite(hour)) return null;
  const band = BANDS.findIndex((b) => hour >= b.from && hour < b.to);
  return { day, band: band < 0 ? null : band };
}

export function bestTimes(calls: Array<{ at: string; outcome: string }>, timeZone: string, outcomes: Outcome[] = DEFAULT_OUTCOMES): BestTimes {
  const known = new Map(outcomes.map((o) => [o.key, o.connected]));
  const cells: Cell[] = DAYS.flatMap((_, day) => BANDS.map((_, band) => ({ day, band, calls: 0, connected: 0, rate: null as number | null })));
  let total = 0;
  let outside = 0;
  for (const c of calls) {
    if (!known.has(c.outcome)) continue;
    const s = slotOf(c.at, timeZone);
    if (!s) continue;
    total += 1;
    if (s.band === null) {
      outside += 1;
      continue;
    }
    const cell = cells[s.day * BANDS.length + s.band]!;
    cell.calls += 1;
    if (known.get(c.outcome)) cell.connected += 1;
  }
  for (const c of cells) c.rate = c.calls ? c.connected / c.calls : null;
  const best = cells
    .filter((c) => c.calls >= MIN_CALLS && c.connected > 0)
    .sort((a, b) => b.rate! - a.rate! || b.calls - a.calls || a.day - b.day || a.band - b.band)
    .slice(0, 3);
  return { cells, best, calls: total, outside };
}

export const slotWords = (c: { day: number; band: number }): string => `${DAYS[c.day]} ${BANDS[c.band]!.label}`;
