/**
 * The rep's forecast on the phone (Gong F30.7: "submit forecasts" from the mobile app).
 *
 * The website's Pipeline → Forecast board is the source of truth; this reads and writes the SAME route
 * (/api/coach/remote/forecast) and shows only the caller's own numbers — the phone is for a rep to put their number in
 * between calls, not to run the team's board.
 *
 * PURE, so the quarter, "which submission is the latest" and the amount check are tested here rather than trusted to
 * a screen. The quarter rule is the website's (revenue/forecast.ts periodOf, taken from the rep's local date on the
 * board), so the phone and the board never disagree about which quarter "now" is.
 */
import { money, parseMoney } from '@/lib/format';

export type ForecastCategory = 'commit' | 'best_case';

export const CATEGORY_LABEL: Record<ForecastCategory, string> = {
  commit: 'Commit',
  best_case: 'Best case',
};

/** What GET /api/coach/remote/forecast returns — only the fields this screen reads. */
export type ForecastData = {
  period: string;
  viewerId: string;
  dueWeekday: number | null;
  submissions: { userId: string; period: string; category: string; amount: number; createdAt: string; deals: unknown[] }[];
  targets: { userId: string; period: string; amount: number; team?: boolean }[];
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** The quarter a local date (YYYY-MM-DD) falls in, "YYYY-Qn" — the website's periodOf. */
export function periodOf(localDate: string): string {
  const y = Number(localDate.slice(0, 4));
  const m = Number(localDate.slice(5, 7));
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}

/** "Q4 2026" — how a person says it. */
export function periodLabel(period: string): string {
  return `${period.slice(5)} ${period.slice(0, 4)}`;
}

/**
 * The caller's latest number for one category in one quarter, or null. The latest is the newest createdAt (the route
 * returns rows oldest first, but this doesn't rely on that order). Someone else's rows never count, even when a
 * manager's read includes them.
 */
export function latestOwn(data: ForecastData, category: ForecastCategory): { amount: number; createdAt: string; deals: number } | null {
  let best: ForecastData['submissions'][number] | null = null;
  for (const s of data.submissions) {
    if (s.userId !== data.viewerId || s.period !== data.period || s.category !== category) continue;
    if (!best || s.createdAt > best.createdAt) best = s;
  }
  return best ? { amount: best.amount, createdAt: best.createdAt, deals: best.deals.length } : null;
}

/** The caller's own target for the quarter (not their team's), or null. */
export function ownTarget(data: ForecastData): number | null {
  const t = data.targets.find((x) => x.userId === data.viewerId && x.period === data.period && !x.team);
  return t ? t.amount : null;
}

/** "Forecasts are due every Monday." — or says it couldn't be read, rather than showing a default as the setting. */
export function dueText(weekday: number | null): string {
  if (weekday === null || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) return 'The due day couldn’t be read.';
  return `Forecasts are due every ${WEEKDAYS[weekday]}.`;
}

/** The route's limit (zod: 0 … 1e12). */
const MAX_AMOUNT = 1e12;

/**
 * The amount a rep typed, as the number to send — or null with nothing sent. "$12,500" and "12500.50" are fine;
 * "12k", "-5", "1.2.3" and anything over the route's limit are not. Money is never guessed: a misread number would
 * quietly become the rep's forecast.
 */
export function parseForecastAmount(text: string): number | null {
  const v = parseMoney(text);
  if (v === null || v > MAX_AMOUNT) return null;
  return Math.round(v * 100) / 100;
}

/** "$12,500" for a stored number; "—" when there's none. */
export function amountText(amount: number | null): string {
  return amount === null ? '—' : (money(amount) ?? '—');
}
