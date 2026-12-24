/**
 * A CRM invoice's billing period as the dates it was written for. Periods are stored at UTC midnight (the subscription
 * form sends start.setUTCHours(0, 0, 0, 0) and one month on), so they are shown in UTC: shown in the viewer's zone, a
 * Dec 1 → Jan 1 period read "11/30/2026 → 12/31/2026" anywhere west of Greenwich.
 */
export function billingPeriodLabel(startIso: string, endIso: string): string {
  const day = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { timeZone: "UTC" });
  };
  return `${day(startIso)} → ${day(endIso)}`;
}
