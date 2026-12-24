import { useCallback, useEffect, useRef } from "react";

/** The banner reason for a refresh that could not be read: what is on screen stays, and is named as possibly old. */
export const REFRESH_FAILED = "check your connection. What is shown is from the last load and may be out of date";

/**
 * For a page with no banner, whose catch already toasts "Couldn't load …": a later failed load keeps the page, and that
 * toast is what says so. Module-level, so the callback the hook returns stays stable across renders.
 */
export const TOAST_SAYS_IT = (): void => {};

/**
 * What a finance page does when a load throws. The FIRST load has nothing to show, so it hands over to the full
 * could-not-load panel, as before. A LATER one (the refresh after a save, a period or year switch) used to do the same,
 * wiping figures that were on screen a second earlier and the toast that had just confirmed the save. It now keeps them
 * under the page's banner, which says they may be out of date (finance review 2026-12-24).
 */
export function useLoadFailure(
  loaded: boolean,
  setLoadError: (reason: string) => void,
  setLoadFailed: (failed: boolean) => void,
): () => void {
  const loadedRef = useRef(loaded);
  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);
  return useCallback(() => {
    if (loadedRef.current) setLoadError(REFRESH_FAILED);
    else setLoadFailed(true);
  }, [setLoadError, setLoadFailed]);
}
