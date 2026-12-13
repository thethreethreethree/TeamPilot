import type { Attendance } from "./dealAttendance";

/**
 * The deal's buying committee at a glance (gap C-DEAL-47; Gong "multi-threading / buying committee"). From the contacts
 * already on the deal (their role and rank) and who was on its calls (dealAttendance) — nothing new is read. Pure.
 *
 *   · covered: is there a decision maker, a champion, and a senior leader (director, VP or C-level)?
 *   · engaged: people on at least one of the deal's calls in the last ENGAGED_DAYS.
 *   · singleThreaded: the deal has had MIN_CALLS calls or more and only one person has ever been on them — Gong's
 *     "multi-thread before it slips". Never raised before there are calls to judge by, or when attendance wasn't read.
 */
export const ENGAGED_DAYS = 30;
export const MIN_CALLS = 2;
const SENIOR = new Set(["c_level", "vp", "director"]);

export type Committee = {
  decisionMaker: boolean;
  champion: boolean;
  senior: boolean;
  people: number;
  engaged: number | null;
  singleThreaded: boolean;
};

export function buyingCommittee(
  contacts: ReadonlyArray<{ id: string; role: string; rank: string }>,
  attendance: Record<string, Attendance> | null | undefined,
  today: string,
): Committee {
  const on = contacts.filter((c) => c.role !== "removed");
  const todayMs = Date.parse(`${today}T12:00:00Z`);
  const recent = (iso: string | null) => !!iso && todayMs - Date.parse(iso) <= ENGAGED_DAYS * 86_400_000;
  const att = attendance ?? null;
  const calls = att ? Math.max(0, ...on.map((c) => att[c.id]?.of ?? 0)) : 0;
  const everOn = att ? on.filter((c) => (att[c.id]?.on ?? 0) > 0).length : 0;
  return {
    decisionMaker: on.some((c) => c.role === "decision_maker"),
    champion: on.some((c) => c.role === "champion"),
    senior: on.some((c) => SENIOR.has(c.rank)),
    people: on.length,
    engaged: att ? on.filter((c) => recent(att[c.id]?.last ?? null)).length : null,
    singleThreaded: !!att && calls >= MIN_CALLS && everOn === 1,
  };
}
