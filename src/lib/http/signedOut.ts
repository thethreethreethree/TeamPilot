/**
 * The one place a signed-out answer is recognized and worded (CLAUDE.md §2.2: one decision, consumed everywhere).
 *
 * The routes answer a signed-out read "Not authenticated." and the pages offered Try again beside it, which cannot
 * work (supervisor round 6, 2026-12-24). The middleware's MFA 401 (`mfa: true`) asks for the authenticator code and
 * keeps its own sentence. getJson, jsonNamingRefusal and the Integrity page all branch on this.
 */

/** What a signed-out read says, whatever sentence the route put on its 401. */
export const SIGNED_OUT = "Your sign-in has ended. Sign in again.";

/** Whether an answer means the person is signed out: a 401 that is not the MFA step. */
export function isSignedOut(status: number, body: unknown): boolean {
  return status === 401 && !(body && typeof body === "object" && (body as { mfa?: unknown }).mfa);
}

/**
 * A read's body, with a signed-out answer given the one sentence: for pages that branch on `j.error` and must keep
 * every other answer exactly as the route sent it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a drop-in around res.json(), whose callers read their own shape
export function namingSignedOut(status: number, body: any): any {
  if (!isSignedOut(status, body)) return body;
  return { ...(body && typeof body === "object" && !Array.isArray(body) ? body : {}), error: SIGNED_OUT };
}
