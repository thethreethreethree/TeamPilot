/**
 * What changed in the pipeline in a period (2026-11-23; ledger F23.7 "…trends, changes… widgets", LACK).
 *
 * Every prospect fact is an append-only event (0303), so a week's changes are read straight from the record: replay each
 * prospect's events in order and keep the ones inside the period that changed something — a new deal, a stage move, a
 * win, a loss, an amount change, an expected close date pushed out or pulled in. The events written when a prospect is
 * created (within CREATE_WINDOW_MS of its first event) are its creation, not changes. Pure, so every rule is tested.
 */
import { categoryValue, DEAL_CATEGORIES, type DealCategory } from "./revenue/dealCategory";

export const CREATE_WINDOW_MS = 5_000;

export type ProspectEvent = { prospectId: string; kind: string; value: Record<string, unknown> | null; at: string; id: number };
export type Change =
  | { kind: "new"; prospectId: string; at: string; amount: number | null }
  | { kind: "won" | "lost"; prospectId: string; at: string; amount: number | null }
  | { kind: "stage"; prospectId: string; at: string; from: string | null; to: string | null }
  | { kind: "amount"; prospectId: string; at: string; from: number | null; to: number | null }
  | { kind: "close_slipped" | "close_pulled_in"; prospectId: string; at: string; from: string; to: string };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function pipelineChanges(events: ProspectEvent[], from: string, to: string): Change[] {
  const inPeriod = (at: string) => at >= from && at < to;
  const byProspect = new Map<string, ProspectEvent[]>();
  for (const e of events) byProspect.set(e.prospectId, [...(byProspect.get(e.prospectId) ?? []), e]);
  const out: Change[] = [];
  for (const [prospectId, list] of byProspect) {
    list.sort((a, b) => a.id - b.id);
    const createdAt = Date.parse(list[0]!.at);
    let status: string | null = null;
    let label: string | null = null;
    let amount: number | null = null;
    let close: string | null = null;
    for (const e of list) {
      const creating = Date.parse(e.at) - createdAt <= CREATE_WINDOW_MS;
      const v = e.value ?? {};
      if (e.kind === "stage") {
        const nextStatus = str(v.status) ?? "open";
        const nextLabel = str(v.label);
        if (!creating && inPeriod(e.at)) {
          if (nextStatus !== status && (nextStatus === "won" || nextStatus === "lost")) out.push({ kind: nextStatus, prospectId, at: e.at, amount });
          else if (nextStatus === "open" && nextLabel !== label) out.push({ kind: "stage", prospectId, at: e.at, from: label, to: nextLabel });
        }
        status = nextStatus;
        label = nextLabel;
      } else if (e.kind === "amount") {
        const next = num(v.amount);
        if (!creating && inPeriod(e.at) && next !== amount) out.push({ kind: "amount", prospectId, at: e.at, from: amount, to: next });
        amount = next;
      } else if (e.kind === "close_date") {
        const next = str(v.date);
        if (!creating && inPeriod(e.at) && close && next && next !== close) out.push({ kind: next > close ? "close_slipped" : "close_pulled_in", prospectId, at: e.at, from: close, to: next });
        close = next;
      }
    }
    if (inPeriod(list[0]!.at)) out.push({ kind: "new", prospectId, at: list[0]!.at, amount });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** Counts and value per kind, for the card's headline. */
export function summarize(changes: Change[]) {
  const s = { new: 0, newValue: 0, won: 0, wonValue: 0, lost: 0, lostValue: 0, moved: 0, slipped: 0 };
  for (const c of changes) {
    if (c.kind === "new") {
      s.new++;
      s.newValue += c.amount ?? 0;
    }
    if (c.kind === "won") {
      s.won++;
      s.wonValue += c.amount ?? 0;
    }
    if (c.kind === "lost") {
      s.lost++;
      s.lostValue += c.amount ?? 0;
    }
    if (c.kind === "stage") s.moved++;
    if (c.kind === "close_slipped") s.slipped++;
  }
  return s;
}

/**
 * Open pipeline value at each instant in `ends` (2026-11-23; F23.7 trend): replay every prospect's events up to that
 * instant; a prospect counts if it existed, was open, and its value is its latest amount (none = 0, counted apart as
 * unpriced). Erased or later-closed deals count for the weeks they were open — this is the history, not today's view.
 */
/** Each prospect's events, in log order. */
function byProspectOf(events: ProspectEvent[]): Map<string, ProspectEvent[]> {
  const byProspect = new Map<string, ProspectEvent[]>();
  for (const e of events) byProspect.set(e.prospectId, [...(byProspect.get(e.prospectId) ?? []), e]);
  for (const list of byProspect.values()) list.sort((a, b) => a.id - b.id);
  return byProspect;
}

/**
 * One prospect's state just before `end`: whether it existed, its status, latest amount and latest forecast category
 * (C-FCST-15; the base category, null when never set or cleared). The ONE replay openValueAt and categoryValueAt share.
 */
function stateAt(list: ProspectEvent[], end: string): { exists: boolean; status: string; amount: number | null; category: DealCategory | null } {
  let exists = false;
  let status = "open";
  let amount: number | null = null;
  let category: DealCategory | null = null;
  for (const e of list) {
    if (e.at >= end) break;
    exists = true;
    const v = e.value ?? {};
    if (e.kind === "stage") status = str(v.status) ?? "open";
    if (e.kind === "amount") amount = num(v.amount);
    if (e.kind === "forecast_category") category = categoryValue(e.value)?.category ?? null;
  }
  return { exists, status, amount, category };
}

export function openValueAt(events: ProspectEvent[], ends: string[]): Array<{ at: string; open: number; value: number; unpriced: number }> {
  const byProspect = byProspectOf(events);
  return ends.map((end) => {
    let open = 0;
    let value = 0;
    let unpriced = 0;
    for (const list of byProspect.values()) {
      const { exists, status, amount } = stateAt(list, end);
      if (!exists || status !== "open") continue;
      open++;
      if (amount === null) unpriced++;
      else value += amount;
    }
    return { at: end, open, value, unpriced };
  });
}

/** C-FCST-15: the open value at an instant split by forecast category; `none` = open deals never categorised. */
export type CategoryWeek = { at: string } & Record<DealCategory | "none", number>;
/**
 * The open pipeline value at each instant in `ends`, by the category each deal held THEN (Gong's Deals Analytics weekly
 * forecast-category breakdown). Same replay as openValueAt, so each week's parts add up to its value. Pure.
 */
export function categoryValueAt(events: ProspectEvent[], ends: string[]): CategoryWeek[] {
  const byProspect = byProspectOf(events);
  return ends.map((end) => {
    const w = { at: end, none: 0, ...Object.fromEntries(DEAL_CATEGORIES.map((c) => [c, 0])) } as CategoryWeek;
    for (const list of byProspect.values()) {
      const { exists, status, amount, category } = stateAt(list, end);
      if (!exists || status !== "open" || amount === null) continue;
      w[category ?? "none"] += amount;
    }
    return w;
  });
}

/**
 * Pipeline created per week (Gong gap C-DASH-21 "pipeline generation"): for each week ending at `ends[i]` (the week is
 * the 7 days before it), the deals whose first event falls inside it — the day they were added — and their value as of
 * the week's end (the same replay as openValueAt; a deal added with no amount yet is counted as unpriced). A deal added
 * and closed in the same week still counts: it was pipeline created. Pure.
 */
export type CreatedWeek = { at: string; created: number; value: number; unpriced: number };
export function createdByWeek(events: ProspectEvent[], ends: string[]): CreatedWeek[] {
  const byProspect = byProspectOf(events);
  return ends.map((end) => {
    const start = new Date(Date.parse(end) - 7 * 86_400_000).toISOString();
    const w: CreatedWeek = { at: end, created: 0, value: 0, unpriced: 0 };
    for (const list of byProspect.values()) {
      const first = list[0];
      if (!first || first.at < start || first.at >= end) continue;
      w.created++;
      const { amount } = stateAt(list, end);
      if (amount === null) w.unpriced++;
      else w.value += amount;
    }
    return w;
  });
}

/** Open deals per stage name (the funnel), most first; no stage name counted as "No stage". */
export function stageFunnel(prospects: Array<{ status: string; stageLabel: string | null; amount: number | null }>): Array<{ stage: string; count: number; value: number }> {
  const by = new Map<string, { stage: string; count: number; value: number }>();
  for (const p of prospects) {
    if (p.status !== "open") continue;
    const label = p.stageLabel?.trim() || "No stage";
    const k = label.toLowerCase().replace(/\s+/g, " ");
    const e = by.get(k) ?? { stage: label, count: 0, value: 0 };
    e.count++;
    e.value += p.amount ?? 0;
    by.set(k, e);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.stage.localeCompare(b.stage));
}

/**
 * Pipeline value waterfall (Gong "pipeline change waterfall"; gap C-FCST-14): how the open pipeline's value went from
 * `from` to `to`, step by step, replayed from the same events as openValueAt so the ends ARE openValueAt's. Each deal is
 * judged by where it stood at the two instants — not open at the start and open at the end: added (new or reopened);
 * open at the start and won or lost at the end: its start value leaves as won or lost; open at both: the difference is
 * an increase or a decrease. So start + added − won − lost + increased − decreased = end, exactly, every time. A deal
 * that opened and closed inside the period was never in either end, and is counted apart (`inAndOut`), not in the steps.
 * Pure.
 */
export type Waterfall = { start: number; added: number; won: number; lost: number; increased: number; decreased: number; end: number; inAndOut: number };
export function valueWaterfall(events: ProspectEvent[], from: string, to: string): Waterfall {
  const byProspect = new Map<string, ProspectEvent[]>();
  for (const e of events) byProspect.set(e.prospectId, [...(byProspect.get(e.prospectId) ?? []), e]);
  const at = (list: ProspectEvent[], end: string) => {
    let exists = false;
    let status = "open";
    let amount = 0;
    for (const e of list) {
      if (e.at >= end) break;
      exists = true;
      const v = e.value ?? {};
      if (e.kind === "stage") status = str(v.status) ?? "open";
      if (e.kind === "amount") amount = num(v.amount) ?? 0;
    }
    return { open: exists && status === "open", status: exists ? status : null, value: amount };
  };
  const w: Waterfall = { start: 0, added: 0, won: 0, lost: 0, increased: 0, decreased: 0, end: 0, inAndOut: 0 };
  for (const list of byProspect.values()) {
    list.sort((a, b) => a.id - b.id);
    const a = at(list, from);
    const b = at(list, to);
    if (a.open) w.start += a.value;
    if (b.open) w.end += b.value;
    if (!a.open && b.open) w.added += b.value;
    else if (a.open && !b.open) {
      if (b.status === "won") w.won += a.value;
      else w.lost += a.value;
    } else if (a.open && b.open) {
      if (b.value > a.value) w.increased += b.value - a.value;
      else w.decreased += a.value - b.value;
    } else if (a.status === null && b.status !== null) w.inAndOut += 1; // made in the period, closed by its end
  }
  return w;
}
