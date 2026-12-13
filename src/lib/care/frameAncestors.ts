/**
 * The C.A.R.E widget page's frame-ancestors rule (outside C.A.R.E review 2026-12-14). The widget runs in an iframe on
 * our own origin, so the bootstrap's origin check sees OUR origin, not the customer's site: the tenant's "allowed
 * sites" list restricted nothing. The browser itself enforces frame-ancestors on the page that is framed, so the list
 * is applied there. A tenant with no list keeps today's behaviour (embeddable anywhere) — nothing that works stops.
 *
 * Returns the header value, or null for "no restriction". Each entry is reduced to its origin (scheme + host + port);
 * anything that isn't an http(s) URL is dropped, so a malformed entry can't inject other CSP directives.
 */
export function frameAncestorsFor(allowedOrigins: unknown): string | null {
  if (!Array.isArray(allowedOrigins)) return null;
  const origins = new Set<string>();
  for (const raw of allowedOrigins) {
    if (typeof raw !== "string") continue;
    try {
      const u = new URL(raw.trim());
      if (u.protocol === "https:" || u.protocol === "http:") origins.add(u.origin);
    } catch {
      /* not a URL: dropped */
    }
  }
  if (origins.size === 0) return null;
  return `frame-ancestors 'self' ${[...origins].join(" ")}`;
}
