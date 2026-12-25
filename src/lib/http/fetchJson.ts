/**
 * fetchJson — fetch + parse JSON with HONEST failure.
 *
 * The "error dressed as no-data" class (see docs/FOUNDER-ACTION-QUEUE.md → "finance
 * read-path error handling") comes from the shape `fetch(url).then(x => x.json())`
 * with no `!res.ok` check: a 500 / network / non-JSON failure silently becomes empty
 * data, and the UI then shows a fake-empty state or an eternal spinner — telling a
 * user their data is gone when the load merely failed.
 *
 * `fetchJson` closes that off at the primitive: it THROWS a typed `FetchJsonError`
 * on every detectable failure —
 *   - a non-2xx HTTP status,
 *   - a network / transport error (no response at all),
 *   - a body that isn't valid JSON,
 *   - (default) a 2xx body carrying a string `error` field — this codebase's
 *     soft-error convention where some routes answer 200 with `{ error: "..." }`.
 * — so a caller's `catch` can reliably tell a load FAILURE from a genuinely-empty
 * result, set a distinct error state, and offer a retry.
 *
 * This is the low-level primitive intended to sit under a future `useResource`-style
 * hook for the finance read pages. It is safe to adopt incrementally: nothing changes
 * until a call site uses it. The hook shape + which pages migrate are a separate
 * (founder-scoped) decision; this file deliberately does not assume them.
 */

import { isSignedOut, namingSignedOut, SIGNED_OUT } from "./signedOut";

export class FetchJsonError extends Error {
  /** HTTP status of the failed response. 0 = network/transport error (no HTTP response). */
  readonly status: number;
  /** The parsed body, when there was one, so a caller can inspect it. `null` otherwise. */
  readonly body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "FetchJsonError";
    this.status = status;
    this.body = body ?? null;
  }
}

/** Pull a non-empty string `error` field out of a parsed body, if present. */
function extractErrorMessage(body: unknown): string | null {
  if (body && typeof body === "object" && "error" in body) {
    const e = (body as { error?: unknown }).error;
    if (typeof e === "string" && e.trim().length > 0) return e;
  }
  return null;
}

export interface FetchJsonInit extends RequestInit {
  /**
   * When true (the default), a 2xx response whose JSON body carries a non-empty
   * string `error` field is treated as a FAILURE and throws. Set false for the rare
   * route where `{ error }` on a 200 is legitimate payload the caller wants to read.
   */
  treatBodyErrorAsFailure?: boolean;
}

export async function fetchJson<T = unknown>(
  input: RequestInfo | URL,
  init?: FetchJsonInit
): Promise<T> {
  const treatBodyError = init?.treatBodyErrorAsFailure ?? true;

  let res: Response;
  try {
    res = await fetch(input, init);
  } catch (e) {
    // No HTTP response at all — DNS failure, offline, aborted, CORS, etc.
    throw new FetchJsonError(
      0,
      e instanceof Error && e.message ? e.message : "Network request failed"
    );
  }

  // Reading the body can itself reject (a body stream that errors or is aborted
  // mid-read). Wrap it so EVERY failure path is a typed FetchJsonError, honoring
  // the contract a caller's catch relies on — never a stray raw error.
  let text: string;
  try {
    text = await res.text();
  } catch (e) {
    throw new FetchJsonError(
      res.status,
      e instanceof Error && e.message ? e.message : "Failed to read response body"
    );
  }
  let body: unknown = undefined;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      // A non-JSON body: a server error page on a non-ok status, or a malformed 2xx.
      // Either way the caller can't use it — surface it as a failure, not empty data.
      throw new FetchJsonError(
        res.status,
        res.ok ? UNREADABLE : refusedSentence(res.status)
      );
    }
  }

  if (!res.ok) {
    throw new FetchJsonError(
      res.status,
      isSignedOut(res.status, body) ? SIGNED_OUT : extractErrorMessage(body) ?? refusedSentence(res.status),
      body
    );
  }

  if (treatBodyError) {
    const softError = extractErrorMessage(body);
    if (softError) throw new FetchJsonError(res.status, softError, body);
  }

  return body as T;
}

/**
 * What a person reads when the server refused a request without saying why. "Request failed (502)" named a status code
 * nobody can act on, and banners repeated it ("Could not load payroll: Request failed (502).") — review 2026-12-24.
 * Each sentence says what happened and whether trying again can help.
 */
function refusedSentence(status: number): string {
  if (status === 401) return SIGNED_OUT;
  if (status === 403) return "You do not have access to this.";
  if (status === 404) return "This could not be found.";
  if (status === 408 || status === 504) return "The server took too long to answer. Try again in a moment.";
  if (status === 413) return "That is too large to send.";
  if (status === 429) return "Too many requests at once. Try again in a moment.";
  if (status >= 500) return "The server had a problem. Try again in a moment.";
  return "The server refused this request.";
}
/** A 2xx whose body is not JSON: the answer arrived but cannot be used. */
const UNREADABLE = "The server sent an answer that could not be read. Try again in a moment.";

/**
 * The JSON of a read, for pages that branch on `j.error`: a refused answer whose body names no error (a gateway's
 * {"message": …}, an empty object) is given one, so it reaches the page's error branch instead of reading as an empty
 * list. A 2xx body comes back unchanged; a body that isn't JSON still rejects, as `res.json()` did.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a drop-in for res.json(), whose callers read their own shape
export async function jsonNamingRefusal(res: Response): Promise<any> {
  const body: unknown = await res.json();
  // A signed-out read says so in one sentence, whatever the route wrote ("Not authenticated."); the MFA 401 keeps its own.
  if (isSignedOut(res.status, body)) return namingSignedOut(res.status, body);
  if (res.ok || extractErrorMessage(body)) return body;
  return { ...(body && typeof body === "object" && !Array.isArray(body) ? body : {}), error: refusedSentence(res.status) };
}

/**
 * sendJson — the same honesty for a WRITE whose caller branches on `ok` and reads `j.error`.
 *
 * The finance pages wrote `const res = await fetch(...); const j = await res.json(); if (!res.ok) toast(j.error)`.
 * That shape has no failure branch for the two cases a person actually meets: the network drops (fetch rejects) or
 * the platform answers with an HTML error page (a timeout, a crash), so `res.json()` rejects. Either way the click
 * did nothing visible — no toast, and on pages that set a busy flag first, buttons stuck disabled.
 *
 * sendJson never throws. A network failure comes back `ok: false, status: 0` with a "could not reach" error; a body
 * that isn't JSON comes back as `{}` so the caller's own fallback wording shows. The caller's existing
 * `if (!res.ok) return toast.error(j.error ?? "…")` then covers every failure.
 */
export interface SendJsonResult {
  ok: boolean;
  status: number;
  /**
   * A write whose outcome nobody knows: no answer came back, or the platform answered with a failure that has no
   * sentence (a gateway page, a timeout). The server may have done it. The caller must not say it failed, and should
   * read its list again so the person sees whether it went through before pressing again (a second press is a second
   * bill, invoice or payment). Always false for a read.
   */
  unknown: boolean;
  // The routes' bodies are untyped JSON; callers read the fields they know, exactly as they did from res.json().
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  j: any;
}

export const UNREACHABLE = "Could not reach the server. Check your connection and try again.";
/** What a write with no known outcome says (see SendJsonResult.unknown). */
export const MAY_HAVE_GONE_THROUGH =
  "The server did not answer, so this may have gone through. Check before trying again, so it is not done twice.";
/** The title a caller shows over MAY_HAVE_GONE_THROUGH, in place of its own "Couldn't …". */
export const UNSURE_TITLE = "Not sure it went through";

function isWrite(init?: RequestInit): boolean {
  const m = (init?.method ?? "GET").toUpperCase();
  return m !== "GET" && m !== "HEAD";
}

/**
 * Whether a write's failed answer says nothing about its outcome: a gateway page or a timeout (5xx or 408) with no error
 * sentence can come after the write was saved. The one rule sendJson applies, for writes that read the answer
 * themselves (supervisor round 27: the schedule pages and the chat widget called such an answer a refusal).
 */
export function answerMayHaveLanded(status: number, body: unknown): boolean {
  if (status >= 200 && status < 300) return false;
  return (status >= 500 || status === 408) && !extractErrorMessage(body);
}

export async function sendJson(input: RequestInfo | URL, init?: RequestInit): Promise<SendJsonResult> {
  const write = isWrite(init);
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    // No answer: a read simply failed, but a write may have reached the server before the connection dropped.
    return write
      ? { ok: false, status: 0, unknown: true, j: { error: MAY_HAVE_GONE_THROUGH } }
      : { ok: false, status: 0, unknown: false, j: { error: UNREACHABLE } };
  }
  let j: unknown = {};
  try {
    const text = await res.text();
    j = text ? JSON.parse(text) : {};
  } catch {
    j = {};
  }
  if (!j || typeof j !== "object") j = {};
  // A failure the platform answered without a sentence (a gateway page, a timeout) says nothing about a write's outcome.
  // A route that names its error ("Couldn't save the bill.") has answered: that is a refusal, said in its words.
  const unknown = write && answerMayHaveLanded(res.status, j);
  if (unknown) return { ok: false, status: res.status, unknown: true, j: { ...(j as object), error: MAY_HAVE_GONE_THROUGH } };
  // A signed-out answer says so in the one sentence every finance read uses; the MFA 401 keeps its own words.
  return { ok: res.ok, status: res.status, unknown: false, j: namingSignedOut(res.status, j) };
}

/**
 * After a write with no answer (SendJsonResult.unknown), read the list again and ask whether it shows the write: true
 * when it does, false when it does not, null when the read itself failed, so a caller never says it read the list
 * again when it could not (sweep 2026-12-25).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers read their own route's shape
export async function readAgainShows(url: string, shows: (j: any) => boolean): Promise<boolean | null> {
  try {
    return shows(await fetchJson(url, { cache: "no-store" }));
  } catch {
    return null;
  }
}
