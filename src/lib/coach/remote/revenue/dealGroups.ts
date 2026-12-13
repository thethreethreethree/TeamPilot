/**
 * A deal's region and product line (0463; Gong gap C-FCST-05 "forecast roll-ups by region and product line") and the
 * forecast board's roll-up by either. Both are the company's own words, the latest event on the deal's log. Pure.
 */
import { shareOf, type Share } from "./dealSplits";
import { periodRange } from "./forecast";
import { DEAL_TYPE_WORD, type DealType } from "./dealType";

/** The company's own words (0463); a deal type (0476, C-DEAL-13) is one of a fixed list, rolled up by its word. */
export type TextKind = "region" | "product_line";
export type GroupKind = TextKind | "deal_type";
export const GROUP_WORD: Record<GroupKind, string> = { region: "Region", product_line: "Product line", deal_type: "Deal type" };
/** The row a deal without the field falls into — said, never dropped, so the groups add up to the whole board. */
export const NOT_SET = "Not set";

/** The latest { text } per deal for one kind (ties go to the later-written row, as latestCategories). */
export function latestText(events: Array<{ id?: number; prospect_id: string; kind: string; value: unknown; created_at: string }>, kind: TextKind): Map<string, string> {
  const out = new Map<string, { text: string; at: string; id: number }>();
  for (const e of events) {
    if (e.kind !== kind) continue;
    const t = e.value && typeof e.value === "object" ? (e.value as { text?: unknown }).text : undefined;
    if (typeof t !== "string" || !t.trim()) continue;
    const id = typeof e.id === "number" ? e.id : -1;
    const had = out.get(e.prospect_id);
    if (!had || e.created_at > had.at || (e.created_at === had.at && id >= had.id)) out.set(e.prospect_id, { text: t.trim(), at: e.created_at, id });
  }
  return new Map([...out].map(([k, v]) => [k, v.text]));
}

type GDeal = { id?: string; repId: string; status: "open" | "won" | "lost"; amount: number | null; closeDate?: string | null; closedAt?: string | null; closedOn?: string | null; split?: Share[] | null; region?: string | null; productLine?: string | null; dealType?: DealType | null };
export type GroupRow = { group: string; closedWon: number; wonCount: number; openClosing: number; openCount: number; unpriced: number; commit: number; bestCase: number };

const inPeriod = (d: string | null | undefined, r: { start: string; end: string }) => !!d && d.slice(0, 10) >= r.start && d.slice(0, 10) <= r.end;

/**
 * The quarter's computed columns per region or product line: closed won, open closing, and what the deals marked Commit
 * and Best case add up to (the deals' own categories, never the people's submissions — a person's number isn't split
 * by region). Groups match case-insensitively ("emea" and "EMEA" are one), named by the first spelling met. With
 * userId, that person's share of each deal (as metrics()); without, whole deals. Biggest first; "Not set" last.
 */
export function groupRollUp(deals: GDeal[], categories: Record<string, string>, period: string, kind: GroupKind, userId?: string): GroupRow[] {
  const r = periodRange(period);
  const rows = new Map<string, GroupRow>();
  for (const d of deals) {
    const share = userId ? shareOf(d, userId) : 1;
    if (!(share > 0)) continue;
    const won = d.status === "won" && inPeriod(d.closedOn ?? d.closedAt, r);
    const open = d.status === "open" && inPeriod(d.closeDate, r);
    if (!won && !open) continue;
    const raw = (kind === "deal_type" ? (d.dealType ? DEAL_TYPE_WORD[d.dealType] : null) : kind === "region" ? d.region : d.productLine)?.trim() || null;
    const key = raw ? raw.toLowerCase() : "";
    const row = rows.get(key) ?? { group: raw ?? NOT_SET, closedWon: 0, wonCount: 0, openClosing: 0, openCount: 0, unpriced: 0, commit: 0, bestCase: 0 };
    const amt = (d.amount ?? 0) * share;
    if (won) {
      row.closedWon += amt;
      row.wonCount += 1;
    } else {
      row.openClosing += amt;
      row.openCount += 1;
      if (d.amount === null) row.unpriced += 1;
      const c = d.id ? categories[d.id] : undefined;
      if (c === "commit") row.commit += amt;
      else if (c === "best_case") row.bestCase += amt;
    }
    rows.set(key, row);
  }
  const notSet = rows.get("");
  rows.delete("");
  const out = [...rows.values()].sort((a, b) => b.closedWon + b.openClosing - (a.closedWon + a.openClosing) || a.group.localeCompare(b.group));
  return notSet ? [...out, notSet] : out;
}

/** The regions (or product lines) already used in the pipeline, one spelling each, for the deal panel's suggestions. */
export function valuesInUse(deals: Array<{ region?: string | null; productLine?: string | null }>, kind: TextKind): string[] {
  const seen = new Map<string, string>();
  for (const d of deals) {
    const v = (kind === "region" ? d.region : d.productLine)?.trim();
    if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
