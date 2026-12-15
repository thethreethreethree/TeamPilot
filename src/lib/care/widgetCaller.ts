/**
 * Which site is the C.A.R.E widget being used on? (review 2026-12-15)
 *
 * The widget runs in an iframe served from EloState's own address (/widget/care/<token>). Its calls to the
 * bootstrap, presence and conversations routes are same-origin, so the browser's Origin header is EloState's
 * address, and a same-origin GET carries no Origin at all — only a Referer holding the full iframe URL. Matching
 * either against the tenant's allowed list never succeeded, so the widget was refused on every customer site.
 *
 * The widget therefore reports the page it is embedded in (x-care-host), read from location.ancestorOrigins — which
 * the embedding page cannot forge — or from document.referrer. That report is trusted ONLY when the call itself
 * comes from our own widget page. Any other caller (a direct cross-site call) is judged by its own Origin, as
 * before. A missing or malformed report yields null, which no allowed list matches, so the check fails closed.
 * The frame-ancestors rule in middleware remains a second, browser-enforced layer.
 */
export const WIDGET_HOST_HEADER = "x-care-host";

/** The scheme://host[:port] of a URL, or null when it is not an http(s) URL. */
export function originOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function widgetCallerOrigin(args: {
  origin: string | null;
  referer: string | null;
  host: string | null;
  ownOrigin: string;
}): string | null {
  const caller = originOf(args.origin) ?? originOf(args.referer);
  if (caller !== args.ownOrigin) return caller;
  // Our own widget page is calling: the site that matters is the one embedding it. The report must already be a
  // bare origin; anything else (a path, a non-http scheme) is refused rather than trimmed.
  const host = args.host?.trim() ?? "";
  const hostOrigin = originOf(host);
  return hostOrigin !== null && hostOrigin === host ? hostOrigin : null;
}

/** The embedding site as the widget sees it, for the x-care-host header. Browser only. */
export function embeddingSiteOrigin(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const anc = window.location.ancestorOrigins;
    if (anc && anc.length > 0) return originOf(anc[0]);
  } catch {
    /* not supported */
  }
  return originOf(document.referrer);
}
