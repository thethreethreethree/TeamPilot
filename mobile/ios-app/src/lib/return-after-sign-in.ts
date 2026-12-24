/**
 * Where the gate sends a person after they sign in (founder 2026-12-24). Before, it was always the home tabs, so a
 * sign-in that ended mid-message lost the screen as well as the words. Now a session that ended without the person
 * choosing it remembers the screen, and the same person signing in again goes back to it. Anyone else goes home.
 */
export type EndedAt = { path: string; userId: string } | null;

export const HOME = '/(app)/(tabs)';

/** At the moment the session ends: remembered only when nobody chose it, outside the sign-in screens, for a known person. */
export function rememberWhereEnded(args: {
  endedUnexpectedly: boolean;
  path: string;
  inAuthGroup: boolean;
  userId: string | null;
}): EndedAt {
  if (!args.endedUnexpectedly || args.inAuthGroup || !args.userId) return null;
  if (!args.path.startsWith('/') || args.path === '/') return null;
  return { path: args.path, userId: args.userId };
}

/** After signing in: back to the remembered screen for the same person, home for anyone else. */
export function whereAfterSignIn(ended: EndedAt, signedInUserId: string | null): string {
  return ended && signedInUserId && ended.userId === signedInUserId ? ended.path : HOME;
}

/**
 * The screen's address with its query (supervisor round 19). usePathname drops it, so a Coach screen opened for one
 * session came back as the empty scratch Coach, and the words kept for that session never returned. Values that are
 * lists repeat the key; empty values are left out.
 */
export function pathWithQuery(path: string, params: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    for (const one of ([] as (string | undefined)[]).concat(v)) if (typeof one === 'string' && one !== '') q.append(k, one);
  }
  const query = q.toString();
  return query ? `${path}?${query}` : path;
}
