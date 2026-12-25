/**
 * C-ENAB-43 (0596): collateral in the Engage library — a deck or one-pager kept wherever the company keeps it, added to
 * an email step as a line the rep can reword. Shared by the templates route (which refuses a bad link in words before
 * the 0596 check would) and the Engage screens.
 */

/** A collateral link: https only, no spaces, at most 2000 characters (the 0596 check). Null when it isn't one. */
export function collateralLink(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  // The literal lowercase "https://" the 0596 check demands (review round 43): "HTTPS://x" or "https:x" parse as https
  // URLs, passed here, and failed the database check as a 500 instead of the route's own sentence.
  if (!v || !/^https:\/\/\S+$/.test(v) || v.length > 2000) return null;
  try {
    return new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
}

/** The line a rep adds to an email for one piece of collateral: its name, then its link. */
export function collateralLine(item: { name: string; linkUrl?: string | null }): string | null {
  const link = collateralLink(item.linkUrl);
  return link ? `${item.name.trim()}: ${link}` : null;
}
