import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { keptSetter, readKeptText } from '@/lib/kept-text';

/**
 * useState for a composer whose words must survive the screen being unmounted by a sign-in that ended (kept-text.ts).
 * Starts from what was kept for `key`, and keeps every change. A null key keeps nothing: plain useState (a screen
 * shown signed out has no one to keep the words for: cross-exam round 20).
 */
export function useKeptText(key: string | null): [string, Dispatch<SetStateAction<string>>] {
  const [value, setValue] = useState(() => (key ? readKeptText(key) : ''));
  // The latest words, so a change is kept the moment it is made (keptSetter: cross-exam round 21).
  const latest = useRef(value);
  const set = useCallback<Dispatch<SetStateAction<string>>>((next) => keptSetter(key, latest, setValue)(next), [key]);
  return [value, set];
}
