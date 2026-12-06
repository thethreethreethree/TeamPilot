/**
 * Whether this phone is protected by a passcode (Gong F30.9: "the app only runs on password-protected devices").
 *
 * The app holds customers' recorded calls and transcripts, and a signed-in session survives a restart. On a phone
 * with no passcode, anyone who picks it up has all of it. So the app refuses to run there.
 *
 * The input is expo-local-authentication's getEnrolledLevelAsync(). Read from its iOS source
 * (LocalAuthenticationModule.swift, SDK 57): it returns SECRET (1) when LAPolicy.deviceOwnerAuthentication can be
 * evaluated — which needs a device passcode — and BIOMETRIC (3) when Face ID / Touch ID is enrolled, which iOS only
 * allows on top of a passcode. NONE (0) therefore means: no passcode.
 *
 * Anything else — the call threw, or returned a value this code doesn't know — is 'unknown', and the app is NOT
 * blocked for it. A check that failed has not shown the phone is unprotected, and refusing on a failure would lock
 * every rep out of their work because of a bug. Only a clear NONE blocks.
 */
export type DeviceLockVerdict = 'protected' | 'unprotected' | 'unknown';

/** expo-local-authentication's SecurityLevel values (SDK 57): NONE 0, SECRET 1, BIOMETRIC_WEAK 2, BIOMETRIC_STRONG 3. */
const NONE = 0;
const PROTECTED_LEVELS = new Set([1, 2, 3]);

export function deviceLockVerdict(level: unknown): DeviceLockVerdict {
  if (level === NONE) return 'unprotected';
  if (typeof level === 'number' && PROTECTED_LEVELS.has(level)) return 'protected';
  return 'unknown';
}

/** Only a clear "no passcode" stops the app; protected and unknown both let the rep in. */
export function blocksApp(verdict: DeviceLockVerdict): boolean {
  return verdict === 'unprotected';
}
