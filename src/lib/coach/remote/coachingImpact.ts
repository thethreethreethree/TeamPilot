import { MIN_CLOSED } from "./winLoss";

/**
 * Coaching impact (gap C-ENAB-47; Gong: "5% higher attainment in months when they were coached"). For each rep, their
 * deals closed in the window are split by the calendar month (UTC) they closed in: a month the rep was COACHED — a
 * coaching plan of theirs was open at some point in it (0509), or a manager marked one of their patterns coached in it
 * (pattern_events 'coached', 0258) — or a month they were not. Win rate = won ÷ (won + lost) on each side, shown only
 * from MIN_CLOSED closed deals on that side (§3.4: 2 of 3 is not "67%").
 *
 * HONESTY (§3.5): this is the outcome measured beside the coaching, never the coaching's own say-so — and it is not
 * proof the coaching caused it: deal mix, season and workload change month to month. The screen says so. Pure.
 */
export type Closed = { repId: string; status: "won" | "lost"; closedAt: string };
export type Side = { won: number; lost: number; rate: number | null };
export type RepImpact = { repId: string; coached: Side; notCoached: Side; coachedMonths: number };
export type Impact = { team: { coached: Side; notCoached: Side }; reps: RepImpact[] };

export const month = (iso: string) => iso.slice(0, 7);

/** Every "YYYY-MM" from start to end (inclusive, UTC). */
export function monthsBetween(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (!(s <= e)) return out;
  let y = s.getUTCFullYear();
  let m = s.getUTCMonth();
  const ey = e.getUTCFullYear();
  const em = e.getUTCMonth();
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m + 1).padStart(2, "0")}`);
    m++;
    if (m === 12) { m = 0; y++; }
  }
  return out;
}

/** The months each rep was coached: plans span created → ended (or now); a coached mark is its own month. */
export function coachedMonths(args: {
  plans: Array<{ repId: string; createdAt: string; endedAt: string | null }>;
  coachedMarks: Array<{ repId: string; at: string }>;
  now: string;
}): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (rep: string, ms: string[]) => { const s = out.get(rep) ?? new Set<string>(); for (const m of ms) s.add(m); out.set(rep, s); };
  for (const p of args.plans) add(p.repId, monthsBetween(p.createdAt, p.endedAt ?? args.now));
  for (const c of args.coachedMarks) add(c.repId, [month(c.at)]);
  return out;
}

const side = (won: number, lost: number): Side => ({ won, lost, rate: won + lost >= MIN_CLOSED ? won / (won + lost) : null });

export function coachingImpact(deals: Closed[], coached: Map<string, Set<string>>): Impact {
  const by = new Map<string, { cw: number; cl: number; nw: number; nl: number }>();
  for (const d of deals) {
    const t = by.get(d.repId) ?? { cw: 0, cl: 0, nw: 0, nl: 0 };
    const was = coached.get(d.repId)?.has(month(d.closedAt)) ?? false;
    if (was) d.status === "won" ? t.cw++ : t.cl++;
    else d.status === "won" ? t.nw++ : t.nl++;
    by.set(d.repId, t);
  }
  const reps = [...by.entries()]
    .map(([repId, t]) => ({ repId, coached: side(t.cw, t.cl), notCoached: side(t.nw, t.nl), coachedMonths: coached.get(repId)?.size ?? 0 }))
    .sort((a, b) => b.coached.won + b.coached.lost - (a.coached.won + a.coached.lost) || a.repId.localeCompare(b.repId));
  const sum = (k: "cw" | "cl" | "nw" | "nl") => [...by.values()].reduce((n, t) => n + t[k], 0);
  return { team: { coached: side(sum("cw"), sum("cl")), notCoached: side(sum("nw"), sum("nl")) }, reps };
}
