/**
 * A rep's booking link for Engage emails (0489; Gong gap C-ENG-52). The link is whatever scheduling page the rep uses;
 * a step fills it as {my_booking_link}. The rule the route and the table both hold: https only, no spaces, at most 300
 * characters. The newest row per person is their link; a row with no url clears it.
 */
export const BOOKING_URL_MAX = 300;
const RE = /^https:\/\/[^\s]+$/;

/** The link as typed, trimmed, if it is one we keep; null otherwise. Pure. */
export function cleanBookingUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v || v.length > BOOKING_URL_MAX || !RE.test(v)) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.includes(".") ? v : null;
  } catch {
    return null;
  }
}

/** Each person's current link from their rows (any order); a clearing row removes it. Pure. */
export function currentLinks(rows: Array<{ id: number; user_id: string; url: string | null }>): Map<string, string> {
  const newest = new Map<string, { id: number; url: string | null }>();
  for (const r of rows) {
    const k = String(r.user_id);
    const had = newest.get(k);
    if (!had || r.id > had.id) newest.set(k, { id: r.id, url: r.url });
  }
  const out = new Map<string, string>();
  for (const [k, v] of newest) if (v.url) out.set(k, v.url);
  return out;
}
