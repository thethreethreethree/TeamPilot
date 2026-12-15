/**
 * The calendar day (YYYY-MM-DD) a stored moment falls on, where the person reading it lives. Cutting the ISO string
 * (`startedAt.slice(0, 10)`) gives the UTC day: for a team east of UTC a morning call lands on the day before, and a
 * working day spans two UTC days (review 2026-12-15).
 */

/** The day `iso` falls on in an IANA timezone; null or unset reads as UTC. */
export function dayInZone(iso: string, tz: string | null | undefined): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** The day `iso` falls on for a browser whose getTimezoneOffset() is `offsetMin` (UTC minus local, in minutes). */
export function dayAtOffset(iso: string, offsetMin: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso.slice(0, 10);
  return new Date(t - offsetMin * 60_000).toISOString().slice(0, 10);
}

/** Milliseconds of the wall-clock reading in `tz` at instant `ms`, taken as if it were UTC (an unknown zone reads as UTC). */
function wallMs(ms: number, tz: string): number {
  try {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(ms)
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  } catch {
    return ms;
  }
}

/**
 * The instant a calendar day (YYYY-MM-DD) begins in an IANA timezone, as an ISO string; null or unset reads as UTC.
 * Midnight in Manila on the 1st is 16:00 UTC on the day before. The offset is read twice, so a day whose offset
 * changes overnight (a daylight-saving switch) still starts at its own midnight.
 */
export function dayStartInZone(day: string, tz: string | null | undefined): string {
  const zone = tz || "UTC";
  const [y, m, d] = day.split("-").map(Number);
  const guess = Date.UTC(y!, (m ?? 1) - 1, d ?? 1);
  const first = guess - (wallMs(guess, zone) - guess);
  const second = guess - (wallMs(first, zone) - first);
  return new Date(second).toISOString();
}

/**
 * When the current calendar week (Monday first, as the database board's date_trunc('week')) or month began in `tz`.
 * "This week" on a board means the calendar week where the team is, not the last seven days.
 */
export function periodStartInZone(period: "week" | "month", now: Date, tz: string | null | undefined): string {
  const today = dayInZone(now.toISOString(), tz);
  if (period === "month") return dayStartInZone(`${today.slice(0, 8)}01`, tz);
  const t = Date.parse(`${today}T00:00:00Z`);
  const back = (new Date(t).getUTCDay() + 6) % 7;
  return dayStartInZone(new Date(t - back * 86_400_000).toISOString().slice(0, 10), tz);
}

/** The calendar day (YYYY-MM-DD) of `d` where this browser is. `toISOString().slice(0, 10)` is the UTC day: before 08:00 in Manila it is still yesterday. */
export function localDayOf(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
