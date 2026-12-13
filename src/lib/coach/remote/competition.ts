import { buildPitchLeaderboard } from "@/lib/coach/pitchScore/leaderboard";
import type { AggregablePitch } from "@/lib/coach/pitchScore/aggregate";

/**
 * Online Sales competitions (founder "Online sales coach revision", 2026-12-13: "team vs team or 1-on-1, a prize, your
 * stats vs theirs, live results"; table 0498). Pure: the measures, the input check, the status, and the tally.
 *
 * Results are read live from the same scored calls as the Leaderboard, and points come from buildPitchLeaderboard
 * itself — never a second sum — so a competition can never disagree with the board about a rep's points (§2.2).
 */
export const COMPETITION_MEASURES = ["points", "sold", "calls"] as const;
export type CompetitionMeasure = (typeof COMPETITION_MEASURES)[number];
export const MEASURE_LABEL: Record<CompetitionMeasure, string> = {
  points: "Pitch Score points",
  sold: "Calls sold",
  calls: "Scored calls",
};

/** Mirrors the 0498 check constraint; repFeatures-style drift guard in the tests. */
export const LIMITS = { title: 80, prize: 200, sideName: 40, sideSize: 50, maxDays: 92 } as const;

export type CompetitionInput = {
  title: string;
  measure: CompetitionMeasure;
  prize: string | null;
  startsAt: string;
  endsAt: string;
  sideA: { name: string; reps: string[] };
  sideB: { name: string; reps: string[] };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The one input check (the route answers 400 with the message). Never trusts the client's shape. */
export function parseCompetition(body: unknown): { ok: true; value: CompetitionInput } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = text(b.title);
  if (!title || title.length > LIMITS.title) return { ok: false, error: `Give it a name of up to ${LIMITS.title} characters.` };
  const measure = b.measure as CompetitionMeasure;
  if (!(COMPETITION_MEASURES as readonly string[]).includes(measure)) return { ok: false, error: "Choose what the competition counts." };
  const prize = text(b.prize) || null;
  if (prize && prize.length > LIMITS.prize) return { ok: false, error: `Keep the prize under ${LIMITS.prize} characters.` };
  const start = Date.parse(String(b.startsAt ?? ""));
  const end = Date.parse(String(b.endsAt ?? ""));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { ok: false, error: "Set a start and an end." };
  if (end <= start) return { ok: false, error: "The end must be after the start." };
  if (end - start > LIMITS.maxDays * 86_400_000) return { ok: false, error: `Keep it to ${LIMITS.maxDays} days or fewer.` };
  const side = (v: unknown, fallback: string) => {
    const s = (v ?? {}) as Record<string, unknown>;
    const reps = Array.isArray(s.reps) ? [...new Set(s.reps.map(String))] : [];
    return { name: text(s.name) || fallback, reps };
  };
  const sideA = side(b.sideA, "Side A");
  const sideB = side(b.sideB, "Side B");
  for (const s of [sideA, sideB]) {
    if (s.name.length > LIMITS.sideName) return { ok: false, error: `Keep side names under ${LIMITS.sideName} characters.` };
    if (s.reps.length === 0) return { ok: false, error: "Each side needs at least one rep." };
    if (s.reps.length > LIMITS.sideSize) return { ok: false, error: `A side can hold up to ${LIMITS.sideSize} reps.` };
    if (!s.reps.every((r) => UUID.test(r))) return { ok: false, error: "Unknown rep." };
  }
  if (sideA.reps.some((r) => sideB.reps.includes(r))) return { ok: false, error: "A rep can be on one side only." };
  return { ok: true, value: { title, measure, prize, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), sideA, sideB } };
}

export type CompetitionStatus = "upcoming" | "live" | "ended" | "cancelled";
export function statusOf(c: { startsAt: string; endsAt: string; cancelled: boolean }, now: number): CompetitionStatus {
  if (c.cancelled) return "cancelled";
  if (now < Date.parse(c.startsAt)) return "upcoming";
  if (now < Date.parse(c.endsAt)) return "live";
  return "ended";
}

export type SideResult = { name: string; reps: Array<{ repId: string; value: number }>; total: number; perRep: number; score: number };
export type Tally = { by: "total" | "per_rep"; a: SideResult; b: SideResult; leader: "a" | "b" | "tied" };

/**
 * Each rep's value for the measure over pitches ALREADY limited to the window, then each side's total. Sides of equal
 * size are compared on their total; unequal sides on the average per rep, so a bigger team does not win by headcount —
 * and `by` says which, for the screen to state.
 */
export function tallyCompetition(
  pitches: readonly AggregablePitch[],
  c: { measure: CompetitionMeasure; sideA: { name: string; reps: string[] }; sideB: { name: string; reps: string[] } },
): Tally {
  const value = new Map<string, number>();
  if (c.measure === "points") {
    for (const r of buildPitchLeaderboard(pitches)) value.set(r.repId, r.total_points);
  } else {
    for (const p of pitches) {
      if (!p.repId) continue;
      if (c.measure === "sold" && p.outcome !== "sold") continue;
      value.set(p.repId, (value.get(p.repId) ?? 0) + 1);
    }
  }
  const by: Tally["by"] = c.sideA.reps.length === c.sideB.reps.length ? "total" : "per_rep";
  const side = (s: { name: string; reps: string[] }): SideResult => {
    const reps = s.reps.map((repId) => ({ repId, value: value.get(repId) ?? 0 })).sort((x, y) => y.value - x.value || x.repId.localeCompare(y.repId));
    const total = reps.reduce((n, r) => n + r.value, 0);
    const perRep = Math.round((total / Math.max(1, reps.length)) * 10) / 10;
    return { name: s.name, reps, total, perRep, score: by === "total" ? total : perRep };
  };
  const a = side(c.sideA);
  const b = side(c.sideB);
  return { by, a, b, leader: a.score === b.score ? "tied" : a.score > b.score ? "a" : "b" };
}
