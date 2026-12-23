/**
 * This device's IANA time zone (for example "America/Chicago"), or null when the browser can't say. Used to offer a
 * company its owner's own zone instead of the UTC default: at redemption (/redeem), at the end of the setup wizard
 * (/onboarding) and in the Company panel.
 * Null, not "UTC", when unknown: the callers then leave the zone alone. (doorlog/salesDay.ts has its own
 * deviceTimeZone that falls back to "UTC" for day math; this one is named apart so the two are not confused.)
 */
export function browserTimeZone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof tz === "string" && tz.length > 0 ? tz : null;
  } catch {
    return null;
  }
}
