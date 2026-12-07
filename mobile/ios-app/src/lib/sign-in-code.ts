/**
 * Sign-in codes on the phone (multi-factor sign-in; the website's since 2026-11-23, the phone's since 2026-12-07).
 *
 * WHO DECIDES. The database does: rss_mfa_ok() (migration 0309) is the rule every table's restrictive policy applies —
 * true unless the person turned codes on and this session hasn't passed one. The app calls that same function and
 * branches on its answer (§2.2: consume the verdict, don't re-derive it from the token). Nothing here decides access;
 * a phone that guessed wrong would still be refused by every read.
 *
 * WHAT THE PHONE DOES WITH A "NO". It asks for the 6-digit code and verifies it with the account's authenticator
 * (Supabase challengeAndVerify), which lifts THIS phone's session to aal2 — the website's code step can't, because it
 * works on the website's own cookie session.
 *
 * Pure, so every rule is tested.
 */

/** The verdict as the app uses it. "unknown" = the check itself failed (offline): not treated as a "no". */
export type CodeVerdict = 'clear' | 'needed' | 'unknown';

/**
 * rss_mfa_ok()'s answer → the verdict. Only an explicit false asks for a code. A failed check lets the app open: every
 * read is still judged by the same rule in the database, so an offline phone shows its usual "couldn't load" states
 * instead of trapping a person who has no codes at all behind a code screen they can't pass.
 */
export function codeVerdict(data: unknown, error: unknown): CodeVerdict {
  if (error) return 'unknown';
  if (data === false) return 'needed';
  if (data === true) return 'clear';
  return 'unknown';
}

/** The 6 digits typed or pasted (spaces and dashes allowed, as authenticator apps show them), or null. */
export function codeDigits(raw: string): string | null {
  const d = raw.replace(/[\s-]+/g, '');
  return /^\d{6}$/.test(d) ? d : null;
}

/** Which authenticator to challenge: the account's first verified TOTP factor, or null when there is none. */
export function verifiedTotp(factors: { totp?: { id: string; status: string }[] } | null | undefined): string | null {
  return factors?.totp?.find((f) => f.status === 'verified')?.id ?? null;
}

/** A failed verification, in the website's words (api/me/mfa/verify), never the library's string. */
export function codeFailureMessage(kind: 'mismatch' | 'no-factor' | 'network'): string {
  switch (kind) {
    case 'mismatch':
      return 'That code didn’t match. Check the time on your phone and try the newest code.';
    case 'no-factor':
      return 'No authenticator is set up on this account. Sign out and sign in on the website to set one up.';
    default:
      return 'Couldn’t check your code. Try again when you have signal.';
  }
}

/**
 * Which failure a verify error is. A wrong or expired code is a 4xx from the auth server. No signal (status 0), the
 * library's retryable errors and any 5xx are the connection or the server, not the person's code, so they say "try
 * again" rather than "that code didn't match".
 */
export function codeFailureKind(error: { name?: string; status?: number } | null | undefined): 'mismatch' | 'network' {
  const status = typeof error?.status === 'number' ? error.status : 0;
  if (error?.name === 'AuthRetryableFetchError' || status === 0 || status >= 500) return 'network';
  return 'mismatch';
}
