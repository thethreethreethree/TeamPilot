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
