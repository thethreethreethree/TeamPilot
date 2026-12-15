import type { DealType } from "./dealType";
import { dealRisk, DEFAULT_RISK_LIMITS, lastContactAt, type RiskLevel, type RiskLimits } from "../dealRisk";
import { shownCategory, type CategoryDef, type DealCategory } from "./dealCategory";
import { aiFieldMatches, type BoardCell } from "./aiFields";
import { recentTouches } from "./dealActivity";

/**
 * The deal board (revenue Phase 2; Gong F20.1: filters segment, tabs group with roll-ups, columns show fields, activity,
 * warnings). Pure, so every filter is tested. Risk is dealRisk's verdict, consumed, never re-derived (§2.2).
 */
export type StageKind = "open" | "won" | "lost";
/** `id` (0446): kept across renames, so a renamed stage keeps its deals. */
export type Stage = { name: string; kind: StageKind; stall_days?: number | null; id?: string; /** 0482 (C-DEAL-77): trackers that must be heard on a deal's calls before it moves into this stage. */ requires?: string[]; /** 0485 (C-DEAL-26): from this stage on, a deal should have a contract. */ needs_contract?: boolean };

export type BoardDeal = {
  id: string;
  repId: string;
  name: string | null;
  status: StageKind;
  stageLabel: string | null;
  amount: number | null;
  closeDate?: string | null;
  nextCallDate: string | null;
  lastCallAt: string | null;
  /** 0439: the customer's last reply outside a call; dealRisk counts it against "gone quiet". */
  lastReplyAt?: string | null;
  /** 0440: the last meeting held another tool logged; clears a missed booked call. */
  lastMeetingAt?: string | null;
  createdAt: string;
  nextTodo: { id?: string; title?: string; due: string | null } | null;
  accountId?: string | null;
  accountName?: string | null;
  contacts?: number;
  sentiment?: { last: "warming" | "cooling" | "flat" } | null;
  playbook?: Array<{ letter: string; name: string; state: "empty" | "ai_found" | "noted" | "validated" }>;
  /** 0412 (gap C-DEAL-10): the deal's latest forecast category, as listProspects read it; null = never set. */
  forecastCategory?: DealCategory | null;
  /** 0462: the company entry picked with it. */
  forecastLabel?: string | null;
  /** 0476 (C-DEAL-13): new business, upsell or renewal; null/absent = not set. */
  dealType?: DealType | null;
  /** 0470 (C-AI-09): the deal's AI fields, by field id (aiFields.boardCell); absent = no value. */
  aiFields?: Record<string, BoardCell>;
  /**
   * Gap C-DEAL-14: the trackers heard on this deal's calls (ids, on each call's current transcript, only calls this
   * reader may open — /prospects/mentions?status=all). Absent = not read yet or none heard.
   */
  trackers?: string[];
  /** Gap C-DEAL-06: calls, emails/messages and meetings per week, newest first (dealActivity.ts). Absent = not read. */
  activity?: import("./dealActivity").DealActivity;
};

export type ClosePeriod = "overdue" | "this_month" | "next_month" | "this_quarter" | "next_quarter" | "none";
/**
 * Revenue line 15 (R15b, Gong F20.1 "columns"): the board's optional columns. The deal's own column is always shown.
 * A tab stores the columns it HIDES, so a tab saved before a column existed still shows that column.
 */
export const BOARD_COLUMNS = ["account", "amount", "close", "category", "dealType", "lastCall", "nextCall", "activity", "contacts", "risk", "playbook", "aiFields", "trackers", "todo"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];
export const COLUMN_WORDS: Record<BoardColumn, string> = {
  account: "Account", amount: "Amount", close: "Close", category: "Forecast", dealType: "Type", lastCall: "Last call", nextCall: "Next call", activity: "Activity", contacts: "Contacts", risk: "Risk", playbook: "Playbook", aiFields: "AI fields", trackers: "Trackers", todo: "To do",
};
/**
 * The columns shown, in board order: every column not hidden; the playbook column only when some deal has a playbook;
 * the AI fields (one column per field, drawn by the board) only when the company has set some up; the trackers only
 * when some deal had one heard; the activity weeks only once they were read; the deal type (0476) only when some deal
 * has one. Pure.
 */
export function visibleColumns(hide: readonly string[] | undefined, withPlaybook: boolean, withAiFields = false, withTrackers = false, withActivity = false, withDealType = false): BoardColumn[] {
  const h = new Set(hide ?? []);
  return BOARD_COLUMNS.filter((c) => !h.has(c) && (c !== "playbook" || withPlaybook) && (c !== "aiFields" || withAiFields) && (c !== "trackers" || withTrackers) && (c !== "activity" || withActivity) && (c !== "dealType" || withDealType));
}

export type BoardFilters = {
  status?: StageKind;
  stage?: string; // a stage name, or "(none)" for deals with no stage
  close?: ClosePeriod;
  accountId?: string;
  risk?: RiskLevel | "flagged"; // "flagged" = at_risk or watch
  /**
   * 0412 (gap C-DEAL-10) / 0462: a company category entry's id, or "(none)" for deals never given one. A base id
   * (commit / best_case / pipeline / omitted) matches every deal in that base, whatever entry it was given.
   */
  category?: string;
  /** 0476 (C-DEAL-13): a deal type, or "(none)" for deals with none set. */
  dealType?: DealType | "(none)";
  /** Amount bounds, inclusive (Revenue line 15). With either set, a deal with no amount is left out: unknown isn't in range. */
  minAmount?: number;
  maxAmount?: number;
  /** 0470 (C-AI-09): one AI field and a filter key (aiFields.FILTER_KEY: never a customer's words). */
  aiField?: { id: string; value: string };
  /** C-DEAL-14: a tracker's id; only deals where it was heard on a call this reader may open. */
  tracker?: string;
  q?: string;
  /** R15b: the columns this tab hides (not a filter: no deal is left out because of it). */
  hide?: BoardColumn[];
  /** C-DEAL-03: the order of deals inside each group (not a filter); unset = the list's own order. */
  sort?: BoardSort;
};

/**
 * Gap C-DEAL-03 (Gong's board sort: amount, close date, engagement, to-dos). "Last contact" is EloState's engagement
 * signal — the latest call or customer reply (dealRisk's lastContactAt, consumed) — and is named as what it is.
 */
export const BOARD_SORTS = ["amount", "close", "lastContact", "todo", "active", "expected"] as const;
export type BoardSort = (typeof BOARD_SORTS)[number];
export const SORT_WORDS: Record<BoardSort, string> = { amount: "Biggest amount", close: "Closing soonest", lastContact: "Most recent contact", todo: "Next to-do due", active: "Most active (4 weeks)", expected: "Highest expected value" };

/**
 * The deals in the chosen order; a copy, the input untouched. A deal without the value sorts last (unknown is never read
 * as zero or as "now"); ties keep the list's order. Pure.
 */
export function sortDeals<T extends BoardDeal>(deals: T[], sort: BoardSort | undefined, expectedOf?: (d: T) => number | null): T[] {
  if (!sort) return deals;
  const key = (d: T): number | string | null =>
    sort === "amount" ? d.amount
    : sort === "close" ? d.closeDate ?? null
    : sort === "lastContact" ? (() => { const at = lastContactAt(d); return at ? Date.parse(at) : null; })()
    // C-DEAL-65: touches in the last 4 weeks; not loaded is unknown (last), never "nothing happened".
    : sort === "active" ? (d.activity ? recentTouches(d.activity) : null)
    // C-DEAL-55: amount × the team's own odds at the deal's warning level (expectedValue); unknown sorts last.
    : sort === "expected" ? (expectedOf ? expectedOf(d) : null)
    : d.nextTodo ? d.nextTodo.due ?? "9999-12-31" : null;
  const desc = sort === "amount" || sort === "lastContact" || sort === "active" || sort === "expected";
  return deals
    .map((d, i) => ({ d, i, k: key(d) }))
    .sort((a, b) => {
      if (a.k === null || b.k === null) return a.k === b.k ? a.i - b.i : a.k === null ? 1 : -1;
      const c = typeof a.k === "number" && typeof b.k === "number" ? a.k - b.k : String(a.k).localeCompare(String(b.k));
      return (desc ? -c : c) || a.i - b.i;
    })
    .map((x) => x.d);
}

/** The months a period covers, as YYYY-MM, from `today` (YYYY-MM-DD). */
function monthsOf(period: ClosePeriod, today: string): string[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const ym = (yy: number, mm: number) => {
    const d = new Date(Date.UTC(yy, mm - 1, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  if (period === "this_month") return [ym(y, m)];
  if (period === "next_month") return [ym(y, m + 1)];
  const qStart = Math.floor((m - 1) / 3) * 3 + 1;
  if (period === "this_quarter") return [0, 1, 2].map((k) => ym(y, qStart + k));
  if (period === "next_quarter") return [3, 4, 5].map((k) => ym(y, qStart + k));
  return [];
}

export function closeMatches(closeDate: string | null | undefined, period: ClosePeriod, today: string): boolean {
  if (period === "none") return !closeDate;
  if (!closeDate) return false;
  if (period === "overdue") return closeDate < today;
  return monthsOf(period, today).includes(closeDate.slice(0, 7));
}

export function filterDeals<T extends BoardDeal>(deals: T[], f: BoardFilters, today: string, limits: RiskLimits = DEFAULT_RISK_LIMITS, categories: CategoryDef[] = [], tz?: string | null): T[] {
  const q = f.q?.trim().toLowerCase() ?? "";
  return deals.filter((d) => {
    if (f.status && d.status !== f.status) return false;
    if (f.stage) {
      const label = d.stageLabel?.trim() ?? "";
      if (f.stage === "(none)" ? label !== "" : label.toLowerCase() !== f.stage.trim().toLowerCase()) return false;
    }
    if (f.close && !closeMatches(d.closeDate, f.close, today)) return false;
    if (f.accountId && d.accountId !== f.accountId) return false;
    if (f.category) {
      const shown = shownCategory(categories, d.forecastCategory ? { category: d.forecastCategory, label: d.forecastLabel } : null);
      if (f.category === "(none)" ? !!shown : !shown || (shown.id !== f.category && shown.base !== f.category)) return false;
    }
    if (f.dealType && (f.dealType === "(none)" ? !!d.dealType : d.dealType !== f.dealType)) return false;
    if (f.minAmount !== undefined || f.maxAmount !== undefined) {
      if (d.amount === null) return false;
      if (f.minAmount !== undefined && d.amount < f.minAmount) return false;
      if (f.maxAmount !== undefined && d.amount > f.maxAmount) return false;
    }
    if (f.aiField && !aiFieldMatches(d.aiFields?.[f.aiField.id], f.aiField.value)) return false;
    if (f.tracker && !d.trackers?.includes(f.tracker)) return false;
    if (f.risk) {
      const level = dealRisk(d, today, limits, tz).level;
      if (f.risk === "flagged" ? level === "ok" : level !== f.risk) return false;
    }
    if (q && ![d.name, d.accountName, d.stageLabel].some((x) => x?.toLowerCase().includes(q))) return false;
    return true;
  });
}

/** Roll-up of a set of deals: how many, the amount of those with one, and how many have none (never counted as 0). */
export function rollUp(deals: BoardDeal[]): { count: number; amount: number; unpriced: number } {
  return {
    count: deals.length,
    amount: deals.reduce((s, d) => s + (d.amount ?? 0), 0),
    unpriced: deals.filter((d) => d.amount === null).length,
  };
}

/**
 * Group open deals by stage, in the company's order. Labels not on the list keep their own group after the list
 * (shown as they are, never renamed); deals with no stage come last.
 */
export function byStage(deals: BoardDeal[], stages: Stage[] | null): Array<{ name: string; listed: boolean; deals: BoardDeal[] }> {
  const groups = new Map<string, { name: string; listed: boolean; deals: BoardDeal[] }>();
  for (const s of stages ?? []) if (s.kind === "open") groups.set(s.name.trim().toLowerCase(), { name: s.name, listed: true, deals: [] });
  const none = { name: "No stage", listed: false, deals: [] as BoardDeal[] };
  for (const d of deals) {
    if (d.status !== "open") continue;
    const label = d.stageLabel?.trim();
    if (!label) {
      none.deals.push(d);
      continue;
    }
    const k = label.toLowerCase();
    const g = groups.get(k) ?? { name: label, listed: false, deals: [] };
    g.deals.push(d);
    groups.set(k, g);
  }
  const out = [...groups.values()].filter((g) => g.listed || g.deals.length > 0);
  if (none.deals.length) out.push(none);
  return out;
}

/** The kind (open/won/lost) a stage name carries on the company list; null when the name isn't on it. */
export function kindOf(stages: Stage[] | null, name: string): StageKind | null {
  const s = (stages ?? []).find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
  return s ? s.kind : null;
}

/**
 * Ready-made views (RSS Phase 17a; Gong F20.13 "board recipes"): views the product ships with, next to each person's
 * saved views. Each is only the board's own filters — nothing stored, nothing new computed — so a recipe can never
 * show a deal the person couldn't already filter to, and saving one is saving its filters.
 */
export const BOARD_RECIPES: ReadonlyArray<{ id: string; name: string; why: string; filters: BoardFilters }> = [
  { id: "at-risk", name: "At risk", why: "Open deals with a warning serious enough to act on", filters: { status: "open", risk: "at_risk" } },
  { id: "closing-this-month", name: "Closing this month", why: "Open deals expected to close this calendar month", filters: { status: "open", close: "this_month" } },
  { id: "close-date-passed", name: "Close date passed", why: "Open deals whose expected close date is already behind us", filters: { status: "open", close: "overdue" } },
  { id: "next-quarter", name: "Next quarter's pipeline", why: "Open deals expected to close next quarter", filters: { status: "open", close: "next_quarter" } },
  { id: "commit-this-quarter", name: "Commit this quarter", why: "Open deals marked Commit and expected to close this quarter", filters: { status: "open", category: "commit", close: "this_quarter" } },
  { id: "flagged", name: "Any warning", why: "Open deals at risk or on watch", filters: { status: "open", risk: "flagged" } },
  // C-ACCT-20: renewals due this quarter, each with the board's warnings beside it (0476 deal type). Offered once a deal has a type.
  { id: "renewals-this-quarter", name: "Renewals this quarter", why: "Open renewal deals expected to close this quarter, with their warnings", filters: { status: "open", dealType: "renewal", close: "this_quarter" } },
];

/** A saved view's filters with its stage as named today (0452's stage_now decides; consumed, never re-derived — §2.2). */
export function withStageNow<T extends Record<string, unknown>>(filters: T, stageNow: string | null): T {
  return typeof filters.stage === "string" && stageNow ? { ...filters, stage: stageNow } : filters;
}

/** Two filter sets name the same view: the same non-empty values, whatever the key order. */
export function sameFilters(a: BoardFilters, b: BoardFilters): boolean {
  // Hidden columns change what is shown about each deal, not which deals: a ready-made view stays lit whatever columns you hide.
  const norm = (x: BoardFilters) => Object.entries(x).filter(([k, v]) => k !== "hide" && v !== undefined && v !== "").sort(([k1], [k2]) => (k1 < k2 ? -1 : 1));
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}
