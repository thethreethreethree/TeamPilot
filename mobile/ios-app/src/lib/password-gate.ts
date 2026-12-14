/**
 * The forced first sign-in password change, on the phone (2026-12-09).
 *
 * WHY. A manager adds a rep with the team's SHARED password and the account is flagged
 * `must_change_password` (0235). The website sends a flagged user to /set-password before anything else; this app
 * never looked, so a rep who only ever used the phone kept the shared password for good — and anyone who knew it
 * could sign in as them. The phone now asks the same question and uses the same route (/api/team/set-password,
 * Bearer), which sets the password and clears the flag in one step on the server.
 *
 * FAILS OPEN, on purpose and unlike the website: a profile that cannot be read (offline, an unapplied migration) lets
 * the rep in, and the next launch asks again. Locking a rep out of their recordings at a door because a read failed
 * would cost more than one more launch with the flag still set. The website and the extension are online by
 * definition, so since 2026-12-14 they fail CLOSED on any read error except the missing column (42703).
 */
import { supabase } from '@/lib/supabase';

/** Read fresh, never cached: the answer changes the moment the password is set. */
export async function mustChangePassword(userId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('must_change_password')
      .eq('id', userId)
      .maybeSingle();
    if (error) return false;
    return data?.must_change_password === true;
  } catch {
    return false;
  }
}

export { newPasswordProblem } from './password-policy';
