/**
 * An invitation that is waiting on the new person's email confirmation (audit 2026-12-15).
 *
 * Signing up from an invite link with email confirmation on ends with "check your email, then come back to accept".
 * The confirmation link lands on /login, and a signed-in person with no company is sent to onboarding — where the
 * only obvious path is creating a NEW company. Their team's invitation was one easy-to-miss link away. The code is
 * kept in this browser for a week; onboarding opens on "join with an invite code" with it filled in.
 *
 * This browser only, by design: nothing about an invitation is stored on a server before the person accepts it.
 */
const KEY = "elostate.pendingInvite.v1";
const TTL_MS = 7 * 86_400_000;

export function rememberPendingInvite(code: string, now = Date.now()): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ code, at: now }));
  } catch {
    /* no storage: the person types the code, as before */
  }
}

export function readPendingInvite(now = Date.now()): string | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as { code?: unknown; at?: unknown } | null;
    if (!v || typeof v.code !== "string" || !v.code.trim() || v.code.length > 200 || typeof v.at !== "number") return null;
    if (now - v.at > TTL_MS || v.at > now + 60_000) return null;
    return v.code.trim();
  } catch {
    return null;
  }
}

export function clearPendingInvite(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/**
 * The same gap for an access key (/redeem): "confirm your email, then return to this page and re-enter your key".
 * The key itself is a secret and is NOT kept — only that a redemption is waiting, so onboarding can point back to it
 * instead of opening on creating a company without the pilot.
 */
const REDEEM_KEY = "elostate.pendingRedeem.v1";

export function rememberPendingRedeem(now = Date.now()): void {
  try {
    window.localStorage.setItem(REDEEM_KEY, String(now));
  } catch {
    /* no storage */
  }
}

export function hasPendingRedeem(now = Date.now()): boolean {
  try {
    const at = Number(window.localStorage.getItem(REDEEM_KEY));
    return Number.isFinite(at) && at > 0 && now - at <= TTL_MS && at <= now + 60_000;
  } catch {
    return false;
  }
}

export function clearPendingRedeem(): void {
  try {
    window.localStorage.removeItem(REDEEM_KEY);
  } catch {
    /* nothing to clear */
  }
}

