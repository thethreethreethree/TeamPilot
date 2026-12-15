/**
 * What a person reads when an action on a screen fails.
 *
 * Screens showed `err.message` as it came: a sentence when the server sent one ("That stage is in use"), but the
 * browser's own words when the connection dropped — "Failed to fetch", "Load failed", "NetworkError when attempting
 * to fetch resource" — or a bare status ("HTTP 500", "tags 404") a person cannot act on (review 2026-12-15, first on
 * the sign-in pages, then across 120 dashboard screens). A network failure reads as one plain sentence; an expired
 * session says what to do; a server's sentence is kept; anything else falls back.
 */
const NETWORK = /failed to fetch|load failed|networkerror|network request failed|fetch failed|retryablefetch|err_network|err_internet|timed? ?out/i;
/** A status with no sentence: "HTTP 500", "tags 404", "chunk 3 HTTP 502". */
const BARE_STATUS = /^(HTTP [1-5]\d\d|[a-z]+ [1-5]\d\d|chunk \d+ HTTP [1-5]\d\d)$/;

export function errorText(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const name = err instanceof Error ? err.name : "";
  if (NETWORK.test(raw) || NETWORK.test(name)) return "Couldn't reach the server. Check your connection and try again.";
  // An expired link or session ("Auth session missing!", "JWT expired", "Invalid Refresh Token") is something a person
  // can act on; the provider's words are not.
  if (/session missing|session_not_found|jwt expired|invalid jwt|refresh token/i.test(raw)) {
    return "Your link or session has expired. Request a new link, or sign in again.";
  }
  // A gateway or error page is not JSON; 401 screens parse a reply with res.json(), and its parse error
  // ("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON") is not a sentence for a person.
  if (err instanceof SyntaxError || /is not valid JSON|unexpected token|unexpected end of (JSON|input)|JSON\.parse/i.test(raw)) return fallback;
  // Database wording ("new row violates row-level security policy", "duplicate key value violates unique constraint",
  // "column \"x\" does not exist", "permission denied for table") describes our schema, not anything a person can do.
  if (/violates|row-level security|duplicate key|permission denied for|(column|relation|function) "[^"]+" does not exist|syntax error at or near/i.test(raw)) return fallback;
  // "Couldn't load (HTTP 500)" keeps its sentence without the code.
  const text = raw.trim().replace(/\s*\((?:HTTP |status )?[1-5]\d\d\)(\.?)$/, "$1");
  // A sentence a person can read; an empty message, a bare status, or a code/stack/JSON blob is not one.
  if (!text || text.length > 240 || BARE_STATUS.test(text) || /^\{|^\[|\bat \S+:\d+|^[A-Z][A-Z0-9_]*$/.test(text)) return fallback;
  return text;
}
