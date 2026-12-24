import { useCallback, useEffect, useRef } from "react";
import { KEPT_CLAUSE } from "./loadErrorText";
import { ServerSaid } from "./getJson";

/** The banner reason for a refresh that could not be read: what is on screen stays, and is named as possibly old. */
// Cause-neutral: a dropped connection, a server error and an unreadable answer all land here (cross-examination
// 2026-12-24 found "check your connection" shown for a 5xx).
export const REFRESH_FAILED = `the last refresh did not finish. ${KEPT_CLAUSE}`;

/**
 * What a finance page does when a load throws. The FIRST load has nothing to show, so it hands over to the full
 * could-not-load panel, as before. A LATER one (the refresh after a save, a period or year switch) used to do the same,
 * wiping figures that were on screen a second earlier and the toast that had just confirmed the save. It now keeps them
 * under the page's banner (or FinanceStaleNotice on a page without one), which says they may be out of date (finance review 2026-12-24).
 */
export function useLoadFailure(
  loaded: boolean,
  setLoadError: (reason: string) => void,
  setLoadFailed: (failed: boolean) => void,
): (e?: unknown) => void {
  const loadedRef = useRef(loaded);
  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);
  // Given the error, a refresh the route refused in its own words says those words, then that what is shown may be old.
  return useCallback(
    (e?: unknown) => {
      if (!loadedRef.current) {
        // The first load has nothing to keep, so the full panel shows; a refusal in the route's own words (signed out,
        // no access) is handed to it as the reason, instead of only "Couldn't load" (supervisor round 7, 2026-12-24).
        // Any other failure clears it: a retry in place (Periods) that then drops the connection must not repeat the
        // earlier refusal as its reason (supervisor round 9). "" is "no reason" to loadErrorSuffix and FinanceLoadFailed.
        setLoadError(e instanceof ServerSaid && e.message.trim() ? e.message.trim() : "");
        setLoadFailed(true);
      } else if (e instanceof ServerSaid && e.message.trim()) setLoadError(`${e.message.trim().replace(/\.+$/, "")}. ${KEPT_CLAUSE}`);
      else setLoadError(REFRESH_FAILED);
    },
    [setLoadError, setLoadFailed],
  );
}

/**
 * What a banner page does when the server ANSWERS a load with a refusal (its own sentence: signed out, no access, a
 * bad year). On the first load the sentence is the whole story. Once figures are on screen they stay, so the sentence
 * gains the same "may be out of date" clause a failed refresh gets; before, a refused refresh left last load's
 * figures under "You do not have access to this." with nothing saying they were old (supervisor review 2026-12-24).
 */
export function useRefusedLoad(loaded: boolean, setLoadError: (reason: string) => void): (reason: string) => void {
  const loadedRef = useRef(loaded);
  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);
  return useCallback(
    (reason: string) => {
      const said = reason.trim().replace(/\.+$/, "");
      setLoadError(loadedRef.current ? `${said}. ${KEPT_CLAUSE}` : reason);
    },
    [setLoadError],
  );
}
