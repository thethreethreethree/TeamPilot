/**
 * The one place a signed-out answer is recognized and worded (CLAUDE.md §2.2: one decision, consumed everywhere).
 *
 * The routes answer a signed-out read "Not authenticated." and the pages offered Try again beside it, which cannot
 * work (supervisor round 6, 2026-12-24). The middleware's MFA 401 (`mfa: true`) asks for the authenticator code and
 * keeps its own sentence. getJson, jsonNamingRefusal and the Integrity page all branch on this.
 */

import { decideAuthRedirect } from "@/lib/auth/routeGuard";
import { MFA_REQUIRED_MESSAGE, MFA_VERIFY_PATH, mfaHold } from "@/lib/auth/mfa";

/** What a signed-out read says, whatever sentence the route put on its 401. */
export const SIGNED_OUT = "Your sign-in has ended. Sign in again.";

/** The middleware's 401 when it could not check the sign-in (`unverified: true`); it keeps this sentence. */
export const SIGN_IN_UNVERIFIED = "Your sign-in couldn't be verified. Sign in again.";

/**
 * Whether an answer means the person is signed out: a 401 that is neither the MFA step (`mfa`) nor a sign-in the
 * middleware could not check for a moment (`unverified`). Both of those keep their own sentence.
 */
export function isSignedOut(status: number, body: unknown): boolean {
  if (status !== 401) return false;
  const marks = body && typeof body === "object" ? (body as { mfa?: unknown; unverified?: unknown }) : {};
  return !marks.mfa && !marks.unverified;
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

/**
 * Where a failure line sends a person whose read was refused for their sign-in: signed out, to sign in (returning to
 * this page); owing the authenticator code, to the code screen. Any other failure: null, and the line keeps Try again,
 * which for these two cannot work (supervisor round 7, 2026-12-24). Read from the line's own sentence, because that is
 * all that reaches it; the sentences are the constants above and the middleware's MFA_REQUIRED_MESSAGE.
 */
/** The way-back links open a new tab, so the page they sit on keeps what was typed; their title says so. */
export const NEW_TAB_TITLE = "Opens in a new tab, so this page keeps what you typed. Come back here afterwards.";

export function signInAgainLink(text: string, path: string, search = ""): { label: string; href: string } | null {
  // "Couldn't be verified" gets Sign in too: its likeliest cause is a dead refresh token, and for a sign-in that is in
  // fact fine, /login?next= sends the person straight back to this page, which is what Try again would do (round 9).
  if (text.includes(SIGNED_OUT) || text.includes(SIGN_IN_UNVERIFIED)) {
    return { label: "Sign in", href: decideAuthRedirect({ hasUser: false, path, search }) ?? `/login?next=${encodeURIComponent(path + search)}` };
  }
  if (text.includes(MFA_REQUIRED_MESSAGE)) {
    const hold = mfaHold(path, search);
    return { label: "Enter the code", href: hold.kind === "redirect" ? hold.to : MFA_VERIFY_PATH };
  }
  return null;
}
