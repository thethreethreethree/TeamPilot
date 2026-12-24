/**
 * Text typed into the phone's composers, kept in memory while the app runs (founder 2026-12-24: "revise all similar
 * faulty structure"). When a sign-in ends, the gate moves to the sign-in screen and the screen being typed on is
 * unmounted with its words. Kept here, the words come back when the same person signs in again and the gate returns
 * them to that screen (return-after-sign-in.ts).
 *
 * Memory only: nothing is written to the phone. A different person signing in, or a sign-out the person chose,
 * forgets everything, so no one ever reads what someone else typed.
 */
let owner: string | null = null;
const texts = new Map<string, string>();

/** The person now signed in. A different person from the last one: everything kept is forgotten first. */
export function setKeptTextOwner(userId: string | null): void {
  if (!userId) return;
  if (owner && owner !== userId) texts.clear();
  owner = userId;
}

/** A sign-out the person chose: nothing kept survives it. */
export function forgetKeptText(): void {
  texts.clear();
  owner = null;
}

export function readKeptText(key: string): string {
  return texts.get(key) ?? '';
}

/** Kept while it holds text; an emptied box (sent, or cleared) is forgotten. */
export function keepText(key: string, value: string): void {
  if (value.trim()) texts.set(key, value);
  else texts.delete(key);
}

/**
 * A box the app fills from the record (the Coach's transcript): what the person edited is kept, but a copy the app
 * loaded and the person never touched gives way to a fresh one (supervisor round 20). Kept blindly, a transcript later
 * recovered with the customer's side never reached the Coach: it kept answering on the one-sided copy.
 * `loaded` is what the app last put in the box. Pure, so it is safe inside a state updater.
 */
export function freshUnlessEdited(current: string, loaded: string, fresh: string): string {
  return current.trim() && current !== loaded ? current : fresh;
}

/**
 * Words the app puts into an EMPTY box from its own store (a saved answer's conversation) are the app's copy, not the
 * rep's edit: recorded under `loadedKey`, so a fresher copy arriving later (the transcript) still replaces them
 * (cross-exam round 21: after a relaunch memory is empty, and a restored one-sided copy read as "edited" and kept the
 * recovered transcript out). A box that already holds words is left alone. A null key records nothing.
 */
export function fillIfEmpty(current: string, stored: string, loadedKey: string | null): string {
  if (current) return current;
  if (loadedKey && stored && !readKeptText(loadedKey)) keepText(loadedKey, stored);
  return stored;
}

/**
 * The setter useKeptText hands out, as a plain function so it can be tested without rendering. A change is kept the
 * moment it is made, outside React's state updater: React may never run an updater queued on a screen that has gone,
 * so a message sent after the rep backed out stayed kept and was offered again on return (cross-exam round 21).
 * `latest` holds the words as last set; `show` puts them on screen (React's setState).
 */
export function keptSetter(
  key: string | null,
  latest: { current: string },
  show: (v: string) => void,
): (next: string | ((prev: string) => string)) => void {
  return (next) => {
    const v = typeof next === 'function' ? next(latest.current) : next;
    latest.current = v;
    if (key) keepText(key, v);
    show(v);
  };
}
