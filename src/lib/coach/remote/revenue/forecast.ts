/**
 * The forecast board (revenue Phase 6, 0376; Gong M22). By quarter. Per person: two submitted columns (Commit, Best
 * case), two computed ones (Closed won in the quarter, Open pipeline expected to close in it), and a target. Every
 * submission is kept, so each earlier one is the snapshot Gong takes weekly: accuracy is the forecast standing at a
 * moment ÷ what actually closed by the quarter's end, coloured as Gong's (green 85–115%). Pure, so it is tested.
 */
import { dayStartInZone } from "@/lib/datetime/dayOf";
import { shareOf, type Share } from "./dealSplits";

export type Category = "commit" | "best_case";
/** Forecast due day names (0391), indexed 0 Sunday … 6 Saturday as companies.forecast_due_weekday. */
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export type Submission = { userId: string; period: string; category: Category; amount: number; createdAt: string; deals?: Array<{ id: string; amount: number | null }>; /** 0559: how many open deals stood behind it when more than the 500 kept; null on older rows. */ dealsTotal?: number | null; /** 0434 (F22.3): the quarter's three months, in order; null = not split. */ months?: number[] | null };
export type FDeal = { id?: string; name?: string | null; repId: string; status: "open" | "won" | "lost"; amount: number | null; closeDate?: string | null; closedAt?: string | null; /** Company-local close day (prospects API); falls back to closedAt's UTC day. */ closedOn?: string | null; split?: Share[] | null; region?: string | null; productLine?: string | null; dealType?: import("./dealType").DealType | null; createdAt?: string | null; /** Company-local day it was opened (prospects API); falls back to createdAt's UTC day. */ createdOn?: string | null; /** The deal's latest forecast category, the prospects API's latestCategories verdict; null = never set. */ forecastCategory?: string | null; /** 0462: the company entry picked with it (shownCategory names it). */ forecastLabel?: string | null };

/**
 * Each deal's forecast category, keyed by deal id, as the forecast's columns read it (review 2026-12-20): the verdict the
 * pipeline already carries on every deal it loaded (prospects API, latestCategories), co-owned deals included — so a
 * manager's one-rep view reads the same categories as the rep's own, and nothing re-reads the company's whole history.
 */
export function dealCategories(deals: FDeal[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of deals) if (d.id && d.forecastCategory) out[d.id] = d.forecastCategory;
  return out;
}

/** The quarter a date falls in, 'YYYY-Qn' (UTC calendar quarters). */
export function periodOf(isoDate: string): string {
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}

/** First and last day of a quarter, YYYY-MM-DD. */
export function periodRange(period: string): { start: string; end: string } {
  const [y, q] = [Number(period.slice(0, 4)), Number(period.slice(6))];
  const startM = (q - 1) * 3 + 1;
  const end = new Date(Date.UTC(y, startM + 2, 0)); // day 0 of the next month = last day of this quarter
  return { start: `${y}-${String(startM).padStart(2, "0")}-01`, end: end.toISOString().slice(0, 10) };
}

/** The quarter's three months, 'YYYY-MM', in order. */
export function monthsOf(period: string): string[] {
  const y = Number(period.slice(0, 4));
  const first = (Number(period.slice(6)) - 1) * 3 + 1;
  return [0, 1, 2].map((i) => `${y}-${String(first + i).padStart(2, "0")}`);
}

/**
 * F22.3 (0434): a month split belongs to its amount — three numbers, none negative, adding up to it to the cent. The
 * database's forecast_submissions_months check is the same rule; this copy lets the route and the form say so plainly.
 */
export function splitMatches(months: number[], amount: number): boolean {
  return months.length === 3 && months.every((m) => Number.isFinite(m) && m >= 0) && Math.abs(months[0]! + months[1]! + months[2]! - amount) <= 0.01;
}

/**
 * A starting split for the form only: the person's share of each open deal closing in the quarter, by its close date's
 * month. The person may change it; what is saved is what they submit.
 */
export function splitFromDeals(deals: FDeal[], period: string, userId: string): number[] {
  const months = monthsOf(period);
  const out = [0, 0, 0];
  for (const d of deals) {
    if (d.status !== "open" || !d.closeDate || d.amount === null) continue;
    const i = months.indexOf(d.closeDate.slice(0, 7));
    const share = shareOf(d, userId);
    if (i >= 0 && share > 0) out[i] = out[i]! + d.amount * share;
  }
  return out.map((x) => Math.round(x * 100) / 100);
}

export function shiftPeriod(period: string, by: number): string {
  const y = Number(period.slice(0, 4));
  const q = Number(period.slice(6)) - 1 + by;
  return `${y + Math.floor(q / 4)}-Q${((q % 4) + 4) % 4 + 1}`;
}

const inPeriod = (d: string | null | undefined, r: { start: string; end: string }) => !!d && d.slice(0, 10) >= r.start && d.slice(0, 10) <= r.end;

/**
 * The computed columns for one person (or, with repId omitted, everyone in `deals`). A person's amounts are their
 * share of each deal (0394 splits; shareOf — the rep's whole deal when there's no split); a deal counts for them when
 * they have any share. Everyone's totals are unchanged, since shares add up to 100.
 */
export function metrics(deals: FDeal[], period: string, repId?: string) {
  const r = periodRange(period);
  const share = (d: FDeal) => (repId ? shareOf(d, repId) : 1);
  const mine = deals.filter((d) => share(d) > 0);
  const won = mine.filter((d) => d.status === "won" && inPeriod(d.closedOn ?? d.closedAt, r));
  const open = mine.filter((d) => d.status === "open" && inPeriod(d.closeDate, r));
  const sum = (xs: FDeal[]) => xs.reduce((s, d) => s + (d.amount ?? 0) * share(d), 0);
  return {
    closedWon: sum(won), closedWonCount: won.length,
    openClosing: sum(open), openClosingCount: open.length, openUnpriced: open.filter((d) => d.amount === null).length,
  };
}

/** A person's current number in a column: their latest submission for the quarter (null = not submitted). */
export function latest(subs: Submission[], userId: string, period: string, category: Category): Submission | null {
  let best: Submission | null = null;
  for (const s of subs) if (s.userId === userId && s.period === period && s.category === category && (!best || s.createdAt >= best.createdAt)) best = s; // ties: the later row wins, as in movement()
  return best;
}

/**
 * A person's number as it STOOD when the quarter ended (review 2026-12-20): their latest submission made by the end of
 * its last day — read late enough (12 hours past UTC midnight) that the quarter has ended in every time zone. A number
 * submitted for a finished quarter afterwards is not what was forecast, so accuracy and the commit pattern never read it.
 */
export function standingAtEnd(subs: Submission[], userId: string, period: string, category: Category): Submission | null {
  const cutoff = new Date(Date.parse(`${periodRange(period).end}T23:59:59.999Z`) + 12 * 3_600_000).toISOString();
  return latest(subs.filter((s) => s.createdAt <= cutoff), userId, period, category);
}

/**
 * How a person's number moved (Gong F22.6): their latest submission against the one before it in the same quarter and
 * column — the change in amount, and the open deals that came in behind it or dropped out. Null with fewer than two.
 */
export function movement(subs: Submission[], userId: string, period: string, category: Category): { change: number; added: string[]; dropped: string[]; since: string } | null {
  const mine = subs.filter((s) => s.userId === userId && s.period === period && s.category === category).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  if (mine.length < 2) return null;
  const [before, now] = [mine[mine.length - 2]!, mine[mine.length - 1]!];
  const was = new Set((before.deals ?? []).map((d) => d.id));
  const is = new Set((now.deals ?? []).map((d) => d.id));
  return { change: now.amount - before.amount, added: [...is].filter((id) => !was.has(id)), dropped: [...was].filter((id) => !is.has(id)), since: before.createdAt };
}

/** A team's number: the sum of its people's latest submissions, and how many of them have submitted. */
export function rollUp(subs: Submission[], userIds: string[], period: string, category: Category): { amount: number; submitted: number; of: number } {
  let amount = 0;
  let submitted = 0;
  for (const u of userIds) {
    const s = latest(subs, u, period, category);
    if (s) {
      amount += s.amount;
      submitted += 1;
    }
  }
  return { amount, submitted, of: userIds.length };
}

export type Accuracy = { ratio: number; band: "green" | "pink" | "red" } | null;
/** Gong's colours: green 85–115%, pink 70–84% or 116–130%, red outside. Null when nothing closed (no ratio to take). */
export function accuracyBand(forecast: number, actual: number): Accuracy {
  if (!(actual > 0)) return null;
  const ratio = forecast / actual;
  const pct = ratio * 100;
  const band = pct >= 85 && pct <= 115 ? "green" : (pct >= 70 && pct < 85) || (pct > 115 && pct <= 130) ? "pink" : "red";
  return { ratio, band };
}

/**
 * Accuracy for a finished quarter: the Commit standing at each of a few moments (the snapshot), ÷ what closed won. The
 * moments are the quarter's weeks; a week with no submission yet is left out (nothing was forecast then).
 */
export function accuracyOverQuarter(subs: Submission[], userId: string, period: string, closedWon: number, tz: string | null = null): Array<{ asOf: string; forecast: number; accuracy: Accuracy }> {
  const r = periodRange(period);
  const out: Array<{ asOf: string; forecast: number; accuracy: Accuracy }> = [];
  const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  // Each snapshot is the END of its day in `tz`, the company's zone (review 2026-12-20: 23:59:59 UTC left out a Commit a
  // Pacific rep submitted that afternoon); null is UTC. Times are compared as times, not strings.
  for (let d = dayMs(r.start) + 6 * 86_400_000; d <= dayMs(r.end) + 86_400_000; d += 7 * 86_400_000) {
    const day = iso(d);
    const cutoff = Date.parse(dayStartInZone(iso(d + 86_400_000), tz)) - 1000;
    const standing = subs.filter((s) => s.userId === userId && s.period === period && s.category === "commit" && Date.parse(s.createdAt) <= cutoff).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (standing) out.push({ asOf: day, forecast: standing.amount, accuracy: accuracyBand(standing.amount, closedWon) });
  }
  return out;
}

/**
 * Pacing (revenue Phase 13a; Gong F22.9): won so far against where a straight line to the target says it should be by
 * `today`. Null without a target, or for a quarter not yet begun. Pure.
 */
export function pace(closedWon: number, target: number | null, period: string, today: string): { expected: number; gap: number; ahead: boolean; dayOf: number; days: number } | null {
  if (!target || !(target > 0)) return null;
  const r = periodRange(period);
  const day = (d: string) => Date.parse(`${d}T12:00:00Z`);
  const days = Math.round((day(r.end) - day(r.start)) / 86_400_000) + 1;
  if (today < r.start) return null;
  const dayOf = today > r.end ? days : Math.round((day(today) - day(r.start)) / 86_400_000) + 1;
  const expected = (target * dayOf) / days;
  return { expected, gap: closedWon - expected, ahead: closedWon >= expected, dayOf, days };
}

/**
 * Attainment over quarters (revenue Phase 13a; Gong F23.7): for each quarter, what a person closed won (their share,
 * metrics()) against their target for it. A quarter with no target has attainment null, said as such. Pure.
 */
/**
 * C-FCST-26 (Gong "a unified heat map of our revenue organization"): an attainment percentage's band for the heat map —
 * 0 under half the target, 1 half to 80%, 2 80% to under 100%, 3 at or over target. Null (no target) has no band, so an
 * empty cell is never painted as a cold one. Pure.
 */
export const HEAT_BANDS = ["Under 50%", "50–79%", "80–99%", "100% or more"] as const;
export function heatBand(pct: number | null): 0 | 1 | 2 | 3 | null {
  if (pct === null || !Number.isFinite(pct)) return null;
  return pct >= 100 ? 3 : pct >= 80 ? 2 : pct >= 50 ? 1 : 0;
}

export function attainment(deals: FDeal[], targets: Array<{ userId: string; period: string; amount: number; team?: boolean }>, userId: string, periods: string[]): Array<{ period: string; won: number; target: number | null; pct: number | null }> {
  return periods.map((p) => {
    const won = metrics(deals, p, userId).closedWon;
    const t = targets.find((x) => x.userId === userId && x.period === p && !x.team)?.amount ?? null;
    return { period: p, won, target: t, pct: t && t > 0 ? Math.round((won / t) * 100) : null };
  });
}

/**
 * A person's open deals closing in the quarter that they (or their manager) marked with a forecast category (revenue
 * Phase 13b, 0412): their share of those deals' amounts, and how many. Beside the submitted Commit, it says what the
 * deals themselves add up to. Pure.
 */
export function categoryTotal(deals: FDeal[], categories: Record<string, string>, period: string, userId: string, category: string): { amount: number; count: number } {
  const r = periodRange(period);
  let amount = 0;
  let count = 0;
  for (const d of deals) {
    if (d.status !== "open" || !d.id || categories[d.id] !== category || !inPeriod(d.closeDate, r)) continue;
    const s = shareOf(d, userId);
    if (!(s > 0)) continue;
    amount += (d.amount ?? 0) * s;
    count += 1;
  }
  return { amount, count };
}


/**
 * Pipeline coverage (Gong F22 "coverage"; gap C-FCST-16): the open pipeline expected to close in the quarter ÷ what is
 * still needed to reach the target (target − closed won). Deals marked Omitted are left out: their rep took them out
 * of the forecast. A person's numbers are their share of each deal (as metrics()); with userId omitted, everyone's.
 * Null without a target, or once the quarter is over (nothing left to cover). `reached` when closed won already meets
 * the target. No benchmark is applied here: the ratio is said as it is. Pure.
 */
export function coverage(
  deals: FDeal[],
  categories: Record<string, string>,
  period: string,
  target: number | null,
  today: string,
  userId?: string,
): { ratio: number | null; open: number; remaining: number; reached: boolean; unpriced: number; omitted: number } | null {
  if (!target || !(target > 0)) return null;
  const r = periodRange(period);
  if (today > r.end) return null;
  const share = (d: FDeal) => (userId ? shareOf(d, userId) : 1);
  const won = metrics(deals, period, userId).closedWon;
  let open = 0;
  let unpriced = 0;
  let omitted = 0;
  for (const d of deals) {
    if (d.status !== "open" || !inPeriod(d.closeDate, r) || !(share(d) > 0)) continue;
    if (d.id && categories[d.id] === "omitted") {
      omitted += 1;
      continue;
    }
    if (d.amount === null) unpriced += 1;
    else open += d.amount * share(d);
  }
  const remaining = target - won;
  if (remaining <= 0) return { ratio: null, open, remaining: 0, reached: true, unpriced, omitted };
  return { ratio: open / remaining, open, remaining, reached: false, unpriced, omitted };
}

export type TargetRow = { userId: string; period: string; amount: number; team?: boolean };

/**
 * The target a group of people is measured against in a quarter (one rule for the forecast board's team row and the
 * deal board's quarter line, C-DEAL-75): the viewer's own team target when the view is their team and one is set, else
 * the sum of the people's own targets; null when none is set. Pure.
 */
export function scopeTarget(targets: TargetRow[], viewerId: string, period: string, people: string[], teamView: boolean): number | null {
  const team = targets.find((t) => t.team && t.userId === viewerId && t.period === period)?.amount ?? null;
  if (teamView && team !== null) return team;
  const sum = people.reduce((s, u) => s + (targets.find((t) => t.userId === u && t.period === period && !t.team)?.amount ?? 0), 0);
  return sum || null;
}

/** The order a deal is counted toward the target: what its rep already stands behind first. No category sorts after Pipeline. */
const PATH_ORDER: Record<string, number> = { commit: 0, best_case: 1, pipeline: 2 };

/**
 * Path to target (Gong "Revenue Insights: deals to hit target"; gap C-FCST-18): which open deals closing in the quarter
 * would cover what is still needed (target − closed won) — the deals coverage() counts, in the order their reps stand
 * behind them (Commit, Best case, Pipeline, no category), then by close date, then the larger first. `deals` are taken
 * until their sum meets the gap; `short` is what is left if every one of them were won. Omitted and unpriced deals are
 * never counted (as coverage()). Null without a target, after the quarter, or once closed won meets the target. A
 * person's amount is their share of each deal. Pure.
 */
export function pathToTarget<T extends FDeal>(
  deals: T[],
  categories: Record<string, string>,
  period: string,
  target: number | null,
  today: string,
  userId?: string,
): { remaining: number; deals: Array<{ deal: T; amount: number; category: string | null }>; short: number; outOf: number } | null {
  const c = coverage(deals, categories, period, target, today, userId);
  if (!c || c.reached) return null;
  const r = periodRange(period);
  const share = (d: FDeal) => (userId ? shareOf(d, userId) : 1);
  const open = deals
    .filter((d) => d.status === "open" && inPeriod(d.closeDate, r) && share(d) > 0 && d.amount !== null && !(d.id && categories[d.id] === "omitted"))
    .map((d) => ({ deal: d, amount: (d.amount as number) * share(d), category: (d.id && categories[d.id]) || null }))
    .sort((a, b) => (PATH_ORDER[a.category ?? ""] ?? 3) - (PATH_ORDER[b.category ?? ""] ?? 3) || String(a.deal.closeDate).localeCompare(String(b.deal.closeDate)) || b.amount - a.amount);
  const picked: typeof open = [];
  let sum = 0;
  for (const o of open) {
    if (sum >= c.remaining) break;
    picked.push(o);
    sum += o.amount;
  }
  return { remaining: c.remaining, deals: picked, short: Math.max(0, c.remaining - sum), outOf: open.length };
}

/**
 * Pipeline created (Gong deals dashboard "pipeline created"; gap C-DASH-05): the deals opened in the quarter — whatever
 * became of them since (still open, won or lost) — and what they were worth. A person's amount is their share of each
 * deal, as metrics(). A deal without an amount is counted, not valued (`unpriced`). Pure.
 */
export function pipelineCreated(deals: FDeal[], period: string, userId?: string): { amount: number; count: number; unpriced: number } {
  const r = periodRange(period);
  const share = (d: FDeal) => (userId ? shareOf(d, userId) : 1);
  let amount = 0;
  let count = 0;
  let unpriced = 0;
  for (const d of deals) {
    if (!inPeriod(d.createdOn ?? d.createdAt, r) || !(share(d) > 0)) continue;
    count += 1;
    if (d.amount === null) unpriced += 1;
    else amount += d.amount * share(d);
  }
  return { amount, count, unpriced };
}

/**
 * Forecast inspection (gap C-FCST-19; Gong F22 "deals with warnings on the forecast board"): a person's open deals
 * closing in the quarter (any share, as metrics()) that carry a warning, split at risk / watch. The level is the
 * caller's `judge` — dealRisk's verdict, consumed, never re-derived here (§2.2). Pure.
 */
export function warnedDeals<T extends FDeal>(deals: T[], period: string, judge: (d: T) => "at_risk" | "watch" | "ok", userId?: string): { atRisk: T[]; watch: T[] } {
  const r = periodRange(period);
  const atRisk: T[] = [];
  const watch: T[] = [];
  for (const d of deals) {
    if (d.status !== "open" || !inPeriod(d.closeDate, r)) continue;
    if (userId && !(shareOf(d, userId) > 0)) continue;
    const level = judge(d);
    if (level === "at_risk") atRisk.push(d);
    else if (level === "watch") watch.push(d);
  }
  return { atRisk, watch };
}

/**
 * Key deals (Gong forecast "Key deals" tab; gap C-FCST-22): the quarter's largest open deals — open, closing in the
 * period, priced, not omitted from the forecast — biggest first (then the earliest close), at most `limit`. The same
 * deal filter as pathToTarget, without a target: the deals a leader reviews whatever the number. Pure.
 */
export function keyDeals<T extends FDeal>(
  deals: T[],
  categories: Record<string, string>,
  period: string,
  limit = 10,
): { deals: Array<{ deal: T; amount: number; category: string | null }>; outOf: number; total: number } {
  const r = periodRange(period);
  const open = deals
    .filter((d) => d.status === "open" && inPeriod(d.closeDate, r) && d.amount !== null && d.amount > 0 && !(d.id && categories[d.id] === "omitted"))
    .map((d) => ({ deal: d, amount: d.amount as number, category: (d.id && categories[d.id]) || null }))
    .sort((a, b) => b.amount - a.amount || String(a.deal.closeDate).localeCompare(String(b.deal.closeDate)));
  const picked = open.slice(0, Math.max(0, limit));
  return { deals: picked, outOf: open.length, total: picked.reduce((s, x) => s + x.amount, 0) };
}
