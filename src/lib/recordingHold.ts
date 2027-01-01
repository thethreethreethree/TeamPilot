/**
 * The page's "a call is in progress" mark, which makes VersionWatcher hold its automatic reload
 * (<body data-recording="1">). Several things hold it — the live coaching recorder, the door recorder, C.A.R.E voice mode
 * and live listening — and each used to set and delete the one mark itself, so one ending cleared another's hold while
 * that call was still going (cross-exam round 65). Each now takes a hold and gives it back; the mark goes only when the
 * last hold is given back.
 *
 * `announce: false` gives a hold back without telling VersionWatcher it may reload now: the door recorder's Stop is
 * followed straight away by its save, which an immediate reload would cut off (it then waits for the next quiet check,
 * as before). It dispatches RECORDING_QUIET_END instead, which restarts VersionWatcher's idle countdown.
 */
let holds = 0;

/** Dispatched on window when the last hold is given back with `announce: false`. */
export const RECORDING_QUIET_END = "elostate:recording-quiet-end";

export type ReleaseHold = (opts?: { announce?: boolean }) => void;

export function holdForRecording(): ReleaseHold {
  if (typeof document === "undefined") return () => {};
  holds += 1;
  document.body.dataset.recording = "1";
  let released = false;
  return (opts) => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
    if (holds > 0 || typeof document === "undefined") return;
    delete document.body.dataset.recording;
    if (opts?.announce !== false) window.dispatchEvent(new Event("elostate:recording-ended"));
    // Cross-exam round 67: a quiet release still says the last hold is back, so VersionWatcher starts its idle countdown
    // afresh from here (a whole idle span to read what the page says, then the held update for a tab left alone).
    else window.dispatchEvent(new Event(RECORDING_QUIET_END));
  };
}

/** How many holds are out (for tests). */
export function recordingHolds(): number {
  return holds;
}
