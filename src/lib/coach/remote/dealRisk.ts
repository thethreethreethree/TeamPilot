/**
 * Deal risk and a simple forecast for the Remote Sales pipeline (2026-11-23; gong.io capture M36 "Forecast risk scoring
 * and scenario planning", graded LACK: "Pipeline totals only; no sales forecast, risk score or what-if").
 *
 * Deliberately NOT a model. Each flag is a fact the rep can check and fix — no next call booked, a booked call that
 * passed with no call held, a long silence, an overdue to-do, no amount. The forecast multiplies the open value by
 * THIS pipeline's own closed-deal win rate, and refuses to give a number until enough deals have closed (§3.4: no
 * day-one behavior claiming understanding it cannot have). Pure, so every rule is tested.
 */

export type RiskReason =
  | "no_next_call" | "missed_next_call" | "gone_quiet" | "overdue_todo" | "cooled" | "past_close_date"
  // Revenue Phase 3a (0372; Gong F20.5): raised only when the fact behind it was read (rss_deal_signals) — an absent
  // fact never raises a warning.
  | "ghosted" | "few_contacts" | "no_power" | "no_pricing" | "stalled"
  // 0461 (gap C-DEAL-21; Gong F20.5): a competitor named on one of the deal's calls lately; the close date set before
  // the next booked call (the call would come after the deal was meant to close).
  | "competitor_mentioned" | "close_before_next_call"
  // 0496 (gap C-DEAL-24; Gong "unaddressed objections"): an objection the rep didn't handle on a recent deal call.
  | "unhandled_objection"
  // 0499 (gap C-DEAL-60; Gong "champion health"): the deal is being worked, but its champion hasn't been on a call lately.
  | "champion_quiet"
  // 0504 (gap C-DEAL-35; Gong "no response after proposal sent"): the contract was marked sent, and no call or reply since.
  | "no_reply_after_sent"
  | "no_amount"
  // 0494 (gap C-DEAL-29; Gong "no action items"): an open deal with no open to-do. A data gap like no_amount.
  | "no_todo";
/**
 * Reasons that are gaps in the record, not evidence the deal will slip: shown on the deal, never counted toward its
 * level. The ONE list every consumer reads (§2.2) — the drivers and Ask skip these by asking this set.
 */
export const DATA_GAPS: ReadonlySet<RiskReason> = new Set<RiskReason>(["no_amount", "no_todo"]);
export type RiskLevel = "at_risk" | "watch" | "ok";

export const QUIET_DAYS = 21;
/** Closed deals needed before the pipeline's own win rate is used for a forecast. */
export const MIN_CLOSED_FOR_FORECAST = 5;
/** Gong F20.5 defaults (docs/ELOSTATE-REVENUE-BUILD-PLAN/docs/04-REVENUE-RULES.md; plan R4). */
export const GHOSTED_DAYS = 7; // calls kept happening, but the customer hasn't spoken on one in this long
export const MIN_CONTACTS = 2; // fewer people than this on a deal ...
export const FEW_CONTACTS_AFTER_DAYS = 14; // ... once it has been open this long
export const CLOSE_WINDOW_DAYS = 30; // "no power" and "no pricing" look at deals closing within this many days
/** 0461: a competitor named on a deal's call within this many days is a warning. Not yet a company setting. */
export const COMPETITOR_DAYS = 30;
/** 0496: an objection not handled on a deal call within this many days is a warning. Same window as competitors. */
export const OBJECTION_DAYS = 30;
/** 0499: a champion off every call for this long, while the deal still has calls, is a warning. */
export const CHAMPION_DAYS = 21;
/** 0504: a contract marked sent this many days ago with no call or reply since is a warning. Not yet a company setting. */
export const SENT_SILENCE_DAYS = 7;

/**
 * A company's warning limits (R4, 0407; Gong F20.5): each is a company setting, these constants the defaults when it
 * has set none. One shape, passed to dealRisk by every caller — the board, the panel, Ask, the nightly record.
 */
export type RiskLimits = { quietDays: number; ghostedDays: number; minContacts: number; fewContactsAfterDays: number; closeWindowDays: number };
export const DEFAULT_RISK_LIMITS: RiskLimits = {
  quietDays: QUIET_DAYS,
  ghostedDays: GHOSTED_DAYS,
  minContacts: MIN_CONTACTS,
  fewContactsAfterDays: FEW_CONTACTS_AFTER_DAYS,
  closeWindowDays: CLOSE_WINDOW_DAYS,
};
/** The bounds a company's limits are kept in (the database checks the same). */
export const RISK_LIMIT_BOUNDS: Record<keyof RiskLimits, [number, number]> = {
  quietDays: [1, 365],
  ghostedDays: [1, 365],
  minContacts: [1, 20],
  fewContactsAfterDays: [0, 365],
  closeWindowDays: [1, 365],
};

/** Each warning in words, at a company's limits. */
export function riskWords(l: RiskLimits = DEFAULT_RISK_LIMITS): Record<RiskReason, string> {
  return {
    no_next_call: "No next call booked",
    missed_next_call: "Booked call date passed, no call since",
    gone_quiet: `No call or reply in ${l.quietDays}+ days`,
    overdue_todo: "Overdue to-do",
    cooled: "Customer cooled on the last call",
    past_close_date: "Expected close date passed",
    ghosted: `Customer hasn't spoken on a call in ${l.ghostedDays}+ days`,
    few_contacts: `Fewer than ${l.minContacts} contacts on the deal`,
    no_power: "No director, VP or C-level contact active near close",
    no_pricing: "Price hasn't come up and close is near",
    stalled: "Longer in this stage than its limit",
    competitor_mentioned: `A competitor came up on a call in the last ${COMPETITOR_DAYS} days`,
    close_before_next_call: "Close date is before the next booked call",
    unhandled_objection: `An objection went unanswered on a call in the last ${OBJECTION_DAYS} days`,
    champion_quiet: `Your champion hasn't been on a call in ${CHAMPION_DAYS}+ days`,
    no_reply_after_sent: `Contract sent ${SENT_SILENCE_DAYS}+ days ago, no call or reply since`,
    no_amount: "No deal amount",
    no_todo: "No open to-do",
  };
}
/** The words at the default limits (callers that don't have a company's). */
export const RISK_WORDS: Record<RiskReason, string> = riskWords();

/** What to do about each warning (the deal panel's Warnings tab; Gong F20.5 pairs each warning with a mitigation). */
export const RISK_FIX: Record<RiskReason, string> = {
  no_next_call: "Book the next call while you still have them: a deal with no date drifts.",
  missed_next_call: "Call today, or move the date to when you'll really call.",
  gone_quiet: "Reach out with something new for them: a question, a resource or a proposed date.",
  overdue_todo: "Do it or give it a new date: an overdue promise costs trust.",
  cooled: "Open the last call, find where it turned, and start the next one there.",
  past_close_date: "Ask the customer what changed, then set a close date you both believe.",
  ghosted: "Try another contact on the account, or another way to reach them.",
  few_contacts: "Ask your contact who else is involved, and bring them to the next call.",
  no_power: "Ask who signs off, and get them on a call before the close date.",
  no_pricing: "Bring up price on the next call, so it doesn't surprise anyone at close.",
  stalled: "Agree the step that moves it to the next stage, with a date.",
  competitor_mentioned: "Ask what they like about the other option, and show where you differ on what matters to them.",
  close_before_next_call: "Move the close date to after the next call, or bring the call forward.",
  unhandled_objection: "Open the call, hear the objection, and answer it on the next call or in writing.",
  champion_quiet: "Call your champion before the next meeting: ask what changed, and bring them to it.",
  no_reply_after_sent: "Ask whether the contract reached the right person, and what questions it raised.",
  no_amount: "Add the amount so the forecast counts this deal.",
  no_todo: "Write down the next thing you'll do for this deal, with a date.",
};

/**
 * C-DEAL-74 (Gong "prescriptive actions": Nudge a Prospect, Confirm a Meeting, Engage the CFO): each warning's fix as a
 * short to-do the rep can add in one click from the Warnings tab. The rep's words to keep or change (§3.3); no win-rate
 * lift is claimed — nothing here has measured one (§3.4, §4).
 */
export const RISK_ACTION: Record<RiskReason, string> = {
  no_next_call: "Book the next call",
  missed_next_call: "Call them, or move the next call date",
  gone_quiet: "Reach out with something new",
  overdue_todo: "Do or re-date the overdue to-do",
  cooled: "Review the last call before the next one",
  past_close_date: "Ask what changed and reset the close date",
  ghosted: "Try another contact on the account",
  few_contacts: "Ask who else is involved",
  no_power: "Find who signs off and get them on a call",
  no_pricing: "Bring up price on the next call",
  stalled: "Agree the step to the next stage, with a date",
  competitor_mentioned: "Ask what they like about the other option",
  close_before_next_call: "Line up the close date and the next call",
  unhandled_objection: "Answer the open objection",
  champion_quiet: "Call the champion",
  no_reply_after_sent: "Follow up on the sent contract",
  no_amount: "Add the deal amount",
  no_todo: "Write down the next step for this deal",
};

type P = {
  id: string;
  name: string | null;
  status: "open" | "won" | "lost";
  amount: number | null;
  nextCallDate: string | null;
  /** 0320 — when the rep expects it to close; optional so older callers still type-check. */
  closeDate?: string | null;
  lastCallAt: string | null;
  /**
   * 0439: when the customer last answered outside a call — an email or message received, or a meeting held, logged by
   * another tool (0438). Counts against "gone quiet" like a call. Undefined = not read (older callers): calls only.
   */
  lastReplyAt?: string | null;
  /** 0440: the last meeting held that another tool logged (0438). Clears a missed booked call like a call does. */
  lastMeetingAt?: string | null;
  createdAt: string;
  /** The deal's next open to-do; null = read, and none is open (no_todo); undefined = not read (never raises it). */
  nextTodo?: { due: string | null } | null;
  /** dealSentiment.ts — the last call's net customer sentiment, when read. */
  sentiment?: { last: "warming" | "cooling" | "flat" } | null;
  /** rss_deal_signals (0372). Undefined = not read; each reason below needs its fact. */
  signals?: {
    lastTwoWayAt: string | null;
    pricingMentioned: boolean;
    stageEnteredAt: string | null;
    contacts: Array<{ rank: "c_level" | "vp" | "director" | "manager" | "individual" | "unknown"; lastOnCall: string | null; role?: string | null }>;
    /** 0461: competitors named on the deal's calls, each with the last call it was named on. Undefined = not read. */
    competitors?: Array<{ name: string; at: string }>;
    /** 0496: objections not handled on the deal's calls (the tracker's counted rows), each with its call's start. Undefined = not read. */
    objections?: Array<{ category: string; at: string }>;
  };
  /** The company's limit for the deal's current stage (0372 stall_days), when it has one. */
  stallDays?: number | null;
  /** 0485 / C-DEAL-35: the contract's latest status and when it was set. Undefined = not read (never raises it). */
  contract?: "drafted" | "sent" | "signed" | null;
  contractAt?: string | null;
  /** Calls linked to the deal (ghosted needs at least one). */
  callCount?: number;
};

const DAY = 86_400_000;
/** The deal's last two-way contact: its last call or the customer's last reply (0439), whichever is later. Pure. */
export function lastContactAt(p: { lastCallAt: string | null; lastReplyAt?: string | null }): string | null {
  const a = p.lastCallAt, b = p.lastReplyAt ?? null;
  if (!a || !b) return a ?? b;
  return Date.parse(b) > Date.parse(a) ? b : a;
}
/**
 * The calendar day a moment falls on, in `tz` — the company's timezone on the server, the viewer's (viewerTimeZone)
 * on a screen, matching the today() it passes. Without one it is the UTC day, as before. The UTC day alone (review
 * 2026-12-15) put a call made at 07:30 in Manila on the day before, so a deal whose next call was made on time read
 * "missed next call".
 */
/** The viewer's own timezone, for a screen that passes its local today() to dealRisk. */
export const viewerTimeZone = (): string | null => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};

function dayOf(iso: string, tz?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Why an OPEN deal may slip, and how much: two or more of the first six reasons = at risk; one = watch. A missing
 *  amount is a data gap, shown but never enough on its own to call a deal at risk. `today` is the viewer's YYYY-MM-DD. */
export function dealRisk(p: P, today: string, limits: RiskLimits = DEFAULT_RISK_LIMITS, tz?: string | null): { level: RiskLevel; reasons: RiskReason[] } {
  if (p.status !== "open") return { level: "ok", reasons: [] };
  const reasons: RiskReason[] = [];
  const todayMs = Date.parse(`${today}T12:00:00Z`);
  if (!p.nextCallDate) reasons.push("no_next_call");
  else if (p.nextCallDate < today && ![p.lastCallAt, p.lastMeetingAt ?? null].some((t) => t && dayOf(t, tz) >= p.nextCallDate!)) reasons.push("missed_next_call");
  // A deal never called is measured from the day it was added, against the same company limit (2026-12-06: a fixed
  // 14 days ignored the company's setting, and the warning then said "No call or reply in 21+ days" of a 15-day-old deal).
  const contact = lastContactAt(p) ?? p.createdAt;
  const quiet = todayMs - Date.parse(contact) > limits.quietDays * DAY;
  if (quiet) reasons.push("gone_quiet");
  if (p.nextTodo?.due && p.nextTodo.due < today) reasons.push("overdue_todo");
  // The customer cooled over the last call (net sentiment from its timeline, 2026-11-23).
  if (p.sentiment?.last === "cooling") reasons.push("cooled");
  // The rep's own expected close date passed with the deal still open (0320).
  if (p.closeDate && p.closeDate < today) reasons.push("past_close_date");
  // 0461: the next booked call falls after the expected close date (a passed close date is past_close_date instead).
  else if (p.closeDate && p.nextCallDate && p.nextCallDate > p.closeDate) reasons.push("close_before_next_call");
  // 0504 (C-DEAL-35): the contract went out and the customer hasn't been on a call or replied since. The last contact
  // (call or logged reply, lastContactAt) must be after the day it was marked sent to clear it.
  if (p.contract === "sent" && p.contractAt && todayMs - Date.parse(p.contractAt) > SENT_SILENCE_DAYS * DAY) {
    const last = lastContactAt(p);
    if (!last || Date.parse(last) <= Date.parse(p.contractAt)) reasons.push("no_reply_after_sent");
  }
  // Revenue Phase 3a (Gong F20.5), from rss_deal_signals.
  const sig = p.signals;
  if (sig) {
    const daysSince = (iso: string) => (todayMs - Date.parse(iso)) / DAY;
    // Never spoken on any call: measured from when the deal began (it isn't ghosting on day 0, but a month of calls
    // the customer never spoke on is).
    if ((p.callCount ?? 0) > 0 && daysSince(sig.lastTwoWayAt ?? p.createdAt) > limits.ghostedDays) reasons.push("ghosted");
    if (daysSince(p.createdAt) > limits.fewContactsAfterDays && sig.contacts.length < limits.minContacts) reasons.push("few_contacts");
    const closeIn = p.closeDate ? (Date.parse(`${p.closeDate}T12:00:00Z`) - todayMs) / DAY : null;
    if (closeIn !== null && closeIn >= 0 && closeIn <= limits.closeWindowDays) {
      // Gong: no Director/VP/C-level active in the window, and at least 75% of the contacts with a known title rank
      // below. Contacts with no known title can't fire it.
      const power = ["c_level", "vp", "director"];
      const known = sig.contacts.filter((c) => c.rank !== "unknown");
      const activePower = sig.contacts.some((c) => power.includes(c.rank) && c.lastOnCall && daysSince(c.lastOnCall) <= limits.closeWindowDays);
      if (!activePower && known.length > 0 && known.filter((c) => !power.includes(c.rank)).length / known.length >= 0.75) reasons.push("no_power");
      if (!sig.pricingMentioned) reasons.push("no_pricing");
    }
    if (p.stallDays && sig.stageEnteredAt && daysSince(sig.stageEnteredAt) > p.stallDays) reasons.push("stalled");
    if (sig.competitors?.some((c) => daysSince(c.at) <= COMPETITOR_DAYS)) reasons.push("competitor_mentioned");
    if (sig.objections?.some((o) => daysSince(o.at) <= OBJECTION_DAYS)) reasons.push("unhandled_objection");
    // 0499 (Gong champion health): calls keep happening, but no contact marked champion has been on one in CHAMPION_DAYS.
    // Needs a champion (no role read = never raised), a call within the window (a deal with no recent calls is
    // gone_quiet, not this), and a deal older than the window (a new deal's champion hasn't had time).
    const champions = sig.contacts.filter((c) => c.role === "champion");
    if (
      champions.length > 0 &&
      p.lastCallAt && daysSince(p.lastCallAt) <= CHAMPION_DAYS &&
      daysSince(p.createdAt) > CHAMPION_DAYS &&
      champions.every((c) => !c.lastOnCall || daysSince(c.lastOnCall) > CHAMPION_DAYS)
    ) reasons.push("champion_quiet");
  }
  const serious = reasons.length;
  if (p.amount === null) reasons.push("no_amount");
  if (p.nextTodo === null) reasons.push("no_todo");
  return { level: serious >= 2 ? "at_risk" : serious === 1 ? "watch" : "ok", reasons };
}

export type Forecast = {
  openCount: number;
  openAmount: number;
  closed: number;
  won: number;
  /** won / closed, or null below MIN_CLOSED_FOR_FORECAST closed deals. */
  winRate: number | null;
  /** openAmount × winRate, or null when there is no win rate yet. */
  expected: number | null;
  atRiskCount: number;
  atRiskAmount: number;
  /** What-if: the open value if every at-risk deal is lost. */
  openWithoutAtRisk: number;
  /** Open deals with no amount — not in any total. */
  unpriced: number;
};

export function forecast(prospects: P[], today: string, limits: RiskLimits = DEFAULT_RISK_LIMITS, tz?: string | null): Forecast {
  const open = prospects.filter((p) => p.status === "open");
  const won = prospects.filter((p) => p.status === "won").length;
  const closed = won + prospects.filter((p) => p.status === "lost").length;
  const openAmount = open.reduce((t, p) => t + (p.amount ?? 0), 0);
  const atRisk = open.filter((p) => dealRisk(p, today, limits, tz).level === "at_risk");
  const atRiskAmount = atRisk.reduce((t, p) => t + (p.amount ?? 0), 0);
  const winRate = closed >= MIN_CLOSED_FOR_FORECAST ? won / closed : null;
  return {
    openCount: open.length,
    openAmount,
    closed,
    won,
    winRate,
    expected: winRate === null ? null : openAmount * winRate,
    atRiskCount: atRisk.length,
    atRiskAmount,
    openWithoutAtRisk: openAmount - atRiskAmount,
    unpriced: open.filter((p) => p.amount === null).length,
  };
}

/**
 * The open pipeline by the month the rep expects each deal to close (0320). Deals whose expected date has passed are
 * "past due", not quietly moved; deals with no date are counted apart. Expected value uses the same pipeline win rate as
 * forecast() and is null below MIN_CLOSED_FOR_FORECAST closed deals (§3.4).
 */
export type MonthRow = { month: string; count: number; amount: number; unpriced: number; expected: number | null };
export function forecastByMonth(prospects: P[], today: string): { pastDue: MonthRow; months: MonthRow[]; undated: { count: number; amount: number } } {
  const winRate = forecast(prospects, today).winRate;
  const row = (month: string): MonthRow => ({ month, count: 0, amount: 0, unpriced: 0, expected: winRate === null ? null : 0 });
  const add = (r: MonthRow, p: P) => {
    r.count++;
    if (p.amount === null) r.unpriced++;
    else {
      r.amount += p.amount;
      if (r.expected !== null && winRate !== null) r.expected += p.amount * winRate;
    }
  };
  const pastDue = row("past_due");
  const byMonth = new Map<string, MonthRow>();
  const undated = { count: 0, amount: 0 };
  for (const p of prospects) {
    if (p.status !== "open") continue;
    if (!p.closeDate) {
      undated.count++;
      undated.amount += p.amount ?? 0;
    } else if (p.closeDate < today) add(pastDue, p);
    else {
      const m = p.closeDate.slice(0, 7);
      const r = byMonth.get(m) ?? row(m);
      add(r, p);
      byMonth.set(m, r);
    }
  }
  return { pastDue, months: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)), undated };
}

/** forecastByMonth's months summed into calendar quarters ("2026-Q4"); past due stays apart. Expected stays null when
 *  the months' is (below MIN_CLOSED_FOR_FORECAST closed deals). */
export function byQuarter(months: MonthRow[]): MonthRow[] {
  const q = new Map<string, MonthRow>();
  for (const m of months) {
    const [y, mm] = m.month.split("-");
    const key = `${y}-Q${Math.floor((Number(mm) - 1) / 3) + 1}`;
    const r = q.get(key) ?? { month: key, count: 0, amount: 0, unpriced: 0, expected: m.expected === null ? null : 0 };
    r.count += m.count;
    r.amount += m.amount;
    r.unpriced += m.unpriced;
    if (r.expected !== null && m.expected !== null) r.expected += m.expected;
    q.set(key, r);
  }
  return [...q.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** What-if (2026-11-23): the same deals with some expected close dates moved ON SCREEN ONLY ("" clears one). Nothing
 *  is saved; the forecast is recomputed from the copy. */
export function withMovedDates<T extends { id: string; closeDate?: string | null }>(prospects: T[], moved: Record<string, string>): T[] {
  return prospects.map((p) => (p.id in moved ? { ...p, closeDate: moved[p.id] || null } : p));
}
