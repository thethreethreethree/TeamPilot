/**
 * Open-redirect guard for a post-auth `?next=` destination.
 *
 * Honoring a caller-supplied redirect target is a classic open-redirect vector: `?next=https://evil.com` or
 * the protocol-relative `?next=//evil.com` (and the browser-normalized `/\evil.com`) would bounce a freshly
 * authenticated user — with their session live — to an attacker's site. So we accept ONLY a same-origin
 * RELATIVE path: it must start with a single `/` that is NOT followed by another `/` or a `\` (both of which
 * browsers can treat as protocol-relative). Anything else → null (fall back to the default destination).
 *
 * Used by /login to return a user to where they came from — notably the extension connect flow
 * (`/login?next=%2Fextension%2Fconnect`), so a fresh sign-in completes the token handoff instead of
 * dead-ending on the dashboard.
 */
export function safeRelativePath(next: string | null | undefined): string | null {
  if (typeof next !== "string" || next.length === 0) return null;
  // Must be a rooted relative path; reject protocol-relative (`//`, `/\`) and any scheme (`https:`, `javascript:`).
  if (!/^\/(?![/\\])/.test(next)) return null;
  // No control characters anywhere (review 2026-12-15): browsers and the URL parser drop tab, newline and carriage
  // return before reading a URL, so "/\t/evil.com" passed the check above and then became "//evil.com". A real path
  // never contains them. (A plain space is kept: a search like ?q=hello%20world decodes to one.)
  if (/[\u0000-\u001F\u007F]/.test(next)) return null;
  // The same normalization ends with a single resolve: whatever is left must still land on our own origin.
  try {
    if (new URL(next, "https://same.origin.invalid").origin !== "https://same.origin.invalid") return null;
  } catch {
    return null;
  }
  return next;
}

/**
 * A safe `?next=` that is not itself a login page, else null. Used where a signed-in person is sent on from a
 * login page (the route guard, and the Sales Coach login after sign-in): following a `next` that points back at
 * /login or /sales-coach/login would bounce between them forever.
 */
export function safeNextPastLogin(next: string | null | undefined): string | null {
  const safe = safeRelativePath(next);
  return safe && !/^\/(sales-coach\/)?login(?:[/?#]|$)/.test(safe) ? safe : null;
}
