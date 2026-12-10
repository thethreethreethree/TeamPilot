// Pure (no native imports) so the rule can be tested against the server's, term for term.

/**
 * What is wrong with a new password, before it is sent. The server's validateStrongPassword
 * (src/lib/auth/passwordPolicy.ts) is the authority and its sentence is shown when it refuses; this mirrors it
 * term for term only so a rep is told at once rather than after a round trip.
 */
export function newPasswordProblem(pw: string, confirm: string): string | null {
  if (pw.length < 8) return 'Use at least 8 characters.';
  if (pw.length > 200) return 'Use at most 200 characters.';
  if (!/[a-z]/.test(pw)) return 'Include a lowercase letter.';
  if (!/[A-Z]/.test(pw)) return 'Include an uppercase letter.';
  if (!/[0-9]/.test(pw)) return 'Include a number.';
  if (!/[^A-Za-z0-9\s]/.test(pw)) return 'Include a special character, such as ! @ # $ %.';
  if (pw !== confirm) return 'The two passwords do not match.';
  return null;
}
