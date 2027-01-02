import { weekOf as statsWeekOf } from "./teamStats";
import { stageAllows, trackerAppliesTo } from "./trackers";
/**
 * Message adoption (2026-11-23; ledger F18.1/F18.2 "Initiative board / adoption calculation", graded LACK). A keyword
 * tracker names a message the team should be saying ("the new bundle", "ask about the decision date"). Adoption is the
 * share of calls that say it — overall, per rep and week by week. Pure, so the counting is tested.
 *
 * WHICH CALLS COUNT. A tracker listens to calls analysed after it was created; older calls can be scanned on request,
 * so counting them would mix heard and unheard calls. The denominator is therefore: calls that STARTED on or after the
 * tracker's creation and have been analysed (they have talk stats). A call counts as "said it" only if its CURRENT
 * transcript version (the newest stats version — re-analysed after a trim or correction) has a hit, so a mention a
 * correction removed no longer counts.
 */
/** `stageAtCall` (0420): the stage the call's deal was at when it started (stagesAtCalls); only read for staged trackers. */
export type AdoptionCall = { sessionId: string; repId: string; startedAt: string; version: number; channel?: string | null; stageAtCall?: string | null };
/** What a tracker listens to (0344 dates, 0361 call types): adoption counts only the calls it applies to. */
/** `timeZone`: the company's (companies.timezone) — a tracker's dates are its calendar days (2026-12-06). */
/** `stages` (0420): a staged tracker hears only calls whose deal was at one of them, so only those calls are its denominator. */
/** `weekStart`: the company's first day of the week for the weekly series (companies.workweek_start; Monday when unset). */
/** `unread` (0561): for a smart tracker, the calls whose AI read failed or didn't run (unreadSmartCalls) — never heard. */
/** `until` (0621, review round 75): when the tracker was switched off. It listens to no call that started later. */
export type TrackerScope = { starts_on?: string | null; ends_on?: string | null; channels?: string[] | null; timeZone?: string | null; stages?: string[] | null; weekStart?: number | null; unread?: ReadonlySet<string> | null; until?: string | null };

/** Whether the tracker listens to this call at all: after it started, inside its dates, call types and deal stages. */
export function listensTo(since: number, scope: TrackerScope, c: AdoptionCall): boolean {
  return Date.parse(c.startedAt) >= since && listensBefore(scope.until, c.startedAt) && trackerAppliesTo(scope, c.startedAt, c.channel ?? null) && stageAllows(scope, c.stageAtCall) && !scope.unread?.has(c.sessionId);
}
/** Whether a call started before the tracker was switched off (0621); a tracker still on, or one whose moment wasn't kept, listens on. */
export function listensBefore(until: string | null | undefined, startedAt: string | null | undefined): boolean {
  if (!until) return true;
  const at = startedAt ? Date.parse(startedAt) : NaN;
  return Number.isFinite(at) && at < Date.parse(until);
}
export type AdoptionHit = { sessionId: string; version: number };
export type RepAdoption = { repId: string; calls: number; said: number; rate: number | null };
export type WeekAdoption = { weekStart: string; calls: number; said: number; rate: number | null };

const rate = (said: number, calls: number) => (calls ? said / calls : null);

/** Monday of the week an instant falls in, in the company time zone (the one rule: teamStats weekOf). */
export function weekOf(iso: string, timeZone = "UTC", weekStart = 1): string {
  return statsWeekOf(iso, timeZone, weekStart);
}

export function computeAdoption(trackerCreatedAt: string, calls: AdoptionCall[], hits: AdoptionHit[], scope: TrackerScope = {}) {
  const since = Date.parse(trackerCreatedAt);
  // Only calls the tracker listens to (2026-11-26): a call outside its dates or call types could never be a hit, so
  // counting it as "didn't say it" lowered the rate — a tracker that ended kept sinking with every later call. The same
  // for its deal stages (2026-12-08): a call at another stage is never heard, so it isn't a "didn't say it".
  const counted = calls.filter((c) => listensTo(since, scope, c));
  const said = new Set(hits.map((h) => `${h.sessionId}|${h.version}`));
  const saidIt = (c: AdoptionCall) => said.has(`${c.sessionId}|${c.version}`);

  const byRep = new Map<string, { calls: number; said: number }>();
  const byWeek = new Map<string, { calls: number; said: number }>();
  for (const c of counted) {
    const r = byRep.get(c.repId) ?? { calls: 0, said: 0 };
    const w = byWeek.get(weekOf(c.startedAt, scope.timeZone ?? "UTC", scope.weekStart ?? 1)) ?? { calls: 0, said: 0 };
    r.calls += 1;
    w.calls += 1;
    if (saidIt(c)) {
      r.said += 1;
      w.said += 1;
    }
    byRep.set(c.repId, r);
    byWeek.set(weekOf(c.startedAt, scope.timeZone ?? "UTC", scope.weekStart ?? 1), w);
  }
  const total = counted.length;
  const totalSaid = counted.filter(saidIt).length;
  return {
    calls: total,
    said: totalSaid,
    rate: rate(totalSaid, total),
    reps: [...byRep.entries()].map(([repId, v]) => ({ repId, ...v, rate: rate(v.said, v.calls) })) as RepAdoption[],
    weeks: [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([weekStart, v]) => ({ weekStart, ...v, rate: rate(v.said, v.calls) })) as WeekAdoption[],
  };
}

/** A manager's goal for a message (0318): said in at least / at most this share of calls. */
export type AdoptionGoal = { direction: "at_least" | "at_most"; targetPct: number };

/** Is the actual share on the right side of the goal? null when there is no goal or no calls yet. */
export function goalStatus(goal: AdoptionGoal | null, rate: number | null): "met" | "not_met" | null {
  if (!goal || rate === null) return null;
  const pct = rate * 100;
  return (goal.direction === "at_least" ? pct >= goal.targetPct : pct <= goal.targetPct) ? "met" : "not_met";
}

/** The latest goal row wins; a row with no target means the goal was cleared. Rows may arrive in any order. */
export function currentGoal(rows: Array<{ id: number; direction: string | null; target_pct: number | null }>): AdoptionGoal | null {
  const latest = [...rows].sort((a, b) => b.id - a.id)[0];
  if (!latest || latest.target_pct === null || (latest.direction !== "at_least" && latest.direction !== "at_most")) return null;
  return { direction: latest.direction, targetPct: latest.target_pct };
}

/** Below this many closed deals on either side, the win-rate comparison shows no rate (17c). */
export const MIN_CLOSED_FOR_RATE = 5;

/**
 * Adoption by DEAL (RSS Phase 17b; Gong F18.1/F18.2 "deal-based"): of the deals that had a counted call (the same calls
 * computeAdoption counts — its start, dates and call types), the share where the message was said on at least one of
 * them. A deal with three calls counts once.
 *
 * And (17c; F18.5) among those deals that are now closed: the win rate where it was said against where it wasn't, each
 * with its counts. A side with fewer than MIN_CLOSED_FOR_RATE closed deals shows no rate. This is what happened
 * alongside the message, not proof that saying it won the deal. Pure.
 */
export function dealAdoption(
  trackerCreatedAt: string,
  calls: AdoptionCall[],
  hits: AdoptionHit[],
  scope: TrackerScope,
  dealOf: Map<string, string>,
  statusOf: Map<string, string>,
  /** When each closed deal closed (rss_deal_signals.closed_at, 0375). A call after it doesn't count toward "said" for
   *  the outcome comparison — an onboarding call on a won deal says nothing about why it was won (review 2026-12-01). */
  closedAtOf: Map<string, string> = new Map(),
): {
  deals: number; said: number; rate: number | null;
  /** C-ENAB-32: which deals — said on at least one counted call, or never — so the board can name them. */
  saidIn: string[]; notIn: string[];
  outcomes: { saidClosed: number; saidWon: number; notClosed: number; notWon: number; saidWinRate: number | null; notWinRate: number | null };
} {
  const since = Date.parse(trackerCreatedAt);
  const counted = calls.filter((c) => listensTo(since, scope, c));
  const heard = new Set(hits.map((h) => `${h.sessionId}|${h.version}`));
  const byDeal = new Map<string, boolean>();
  const beforeClose = new Map<string, boolean>(); // said on a call before the deal closed
  for (const c of counted) {
    const deal = dealOf.get(c.sessionId);
    if (!deal) continue; // a call on no deal isn't part of a deal-based rate
    const saidHere = heard.has(`${c.sessionId}|${c.version}`);
    byDeal.set(deal, (byDeal.get(deal) ?? false) || saidHere);
    const closedAt = closedAtOf.get(deal);
    const early = !closedAt || Date.parse(c.startedAt) <= Date.parse(closedAt);
    beforeClose.set(deal, (beforeClose.get(deal) ?? false) || (saidHere && early));
  }
  let said = 0, saidClosed = 0, saidWon = 0, notClosed = 0, notWon = 0;
  const saidIn: string[] = [];
  const notIn: string[] = [];
  for (const [deal, s] of byDeal) {
    if (s) said += 1;
    (s ? saidIn : notIn).push(deal);
    const st = statusOf.get(deal);
    if (st !== "won" && st !== "lost") continue;
    // The outcome comparison counts only what was said before the deal closed.
    if (beforeClose.get(deal)) { saidClosed += 1; if (st === "won") saidWon += 1; }
    else { notClosed += 1; if (st === "won") notWon += 1; }
  }
  const winRate = (won: number, closed: number) => (closed >= MIN_CLOSED_FOR_RATE ? won / closed : null);
  return {
    deals: byDeal.size,
    said,
    rate: byDeal.size ? said / byDeal.size : null,
    saidIn,
    notIn,
    outcomes: { saidClosed, saidWon, notClosed, notWon, saidWinRate: winRate(saidWon, saidClosed), notWinRate: winRate(notWon, notClosed) },
  };
}
