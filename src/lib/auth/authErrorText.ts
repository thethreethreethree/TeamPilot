/**
 * What a person reads when a sign-in, sign-up, password or invitation step fails.
 *
 * These pages showed `err.message` as it came: a sentence when the server sent one ("Invalid login credentials"),
 * but the browser's own words when the connection dropped — "Failed to fetch", "Load failed", "NetworkError when
 * attempting to fetch resource", "AuthRetryableFetchError" — on the first screen a new customer sees (review
 * 2026-12-15). A network failure reads as one plain sentence; a server's sentence is kept; anything else falls back.
 */
const NETWORK = /failed to fetch|load failed|networkerror|network request failed|fetch failed|retryablefetch|err_network|err_internet|timed? ?out/i;

export function authErrorText(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const name = err instanceof Error ? err.name : "";
  if (NETWORK.test(raw) || NETWORK.test(name)) return "Couldn't reach the server. Check your connection and try again.";
  // An expired link or session ("Auth session missing!", "JWT expired", "Invalid Refresh Token") is something a person
  // can act on; the provider's words are not.
  if (/session missing|session_not_found|jwt expired|invalid jwt|refresh token/i.test(raw)) {
    return "Your link or session has expired. Request a new link, or sign in again.";
  }
  const text = raw.trim();
  // A sentence a person can read; an empty message or a bare code/stack is not one.
  if (!text || text.length > 240 || /^\{|^\[|\bat \S+:\d+|^[A-Z_]+$/.test(text)) return fallback;
  return text;
}
