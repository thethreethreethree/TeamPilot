/**
 * What the person has typed on this page and not yet sent (founder 2026-12-24: "revise all similar faulty structure").
 *
 * One record for the whole page, read by everything that might move the page away under the person: SessionWatch (a
 * sign-in that ended) and VersionWatcher (a new version loading itself). Before, only SessionWatch looked, so the
 * update reload threw away a half-written reply the moment a deploy landed and the person paused or switched tabs.
 *
 * Counted: text typed into a box (or a choice made in a list), and only while that box is still on the page and holds
 * something other than what it held before the person started. Not counted: a search or filter box (cross-exam round
 * 18), a date or time picker or a list that sorts or filters the page (supervisor round 19: cheap to set again), a
 * ticked checkbox, a box the app filled itself, a box typed in and put back, a reply already sent and cleared, a box
 * that left with its page (supervisor round 11, cross-exam rounds 13 and 14, supervisor round 15).
 *
 * Submitting a form does NOT stop its boxes counting (supervisor round 20). A send that fails puts the words back
 * without an input event, so dropping the boxes on submit left exactly those words unprotected: the next ended sign-in
 * or update threw them away. A send that worked clears its box, which already stops it counting. A form that keeps its
 * values after a save holds an update until Reload is pressed, which costs a click; losing a message costs the message.
 * The banner and the dialog therefore say "may not be sent", never "is not sent".
 */

const boxes = new Set<Element>();
// What each list held when it was first focused, before any choice: the app's lists are controlled, and React never
// sets defaultSelected for those, so a list changed and put back read as changed for good (supervisor round 15).
let listStart = new WeakMap<HTMLSelectElement, string>();
// The same for a text box: what the app had put in it when it was first focused, so an edit put back is not counted.
let textStart = new WeakMap<HTMLInputElement | HTMLTextAreaElement, string>();
let users = 0;

const NOT_TYPED = new Set([
  "checkbox", "radio", "range", "file", "color", "button", "submit", "reset", "image", "hidden",
  "date", "time", "datetime-local", "month", "week",
]);

// A search or filter box holds words that are cheap to type again, and a list filtered for a whole shift would otherwise
// hold an update (and a sign-in redirect) off for good (cross-exam round 18). A box can also opt out by sitting inside
// data-unsent="ignore".
const SEARCH_WORDS = /^\s*(search|filter|find)\b/i;
const LIST_FILTER_WORDS = /^\s*(search|filter|find|sort|show|view|group by)\b/i;
// A form or region the page labels as its search or filters ("Filters" on Search calls): every box in it is a search
// box, whatever its own placeholder says ("e.g. contract…"). Left counted, the words of a search that already ran held
// the update reload and the sign-in redirect off for as long as the page stayed open (cross-exam round 21).
const REGION_WORDS = /^\s*(search|filters?|find)\b/i;
function isSearchBox(el: Element): boolean {
  if (el.closest('[data-unsent="ignore"]')) return true;
  if (el.getAttribute("role") === "searchbox" || el.closest('[role="search"]')) return true;
  const region = el.closest("form[aria-label], fieldset[aria-label], section[aria-label]");
  if (region && REGION_WORDS.test(region.getAttribute("aria-label") || "")) return true;
  if (el instanceof HTMLInputElement) {
    if (el.type === "search" || el.inputMode === "search") return true;
    return SEARCH_WORDS.test(el.placeholder || "") || SEARCH_WORDS.test(el.getAttribute("aria-label") || "");
  }
  // A list that sorts or filters what the page shows (supervisor round 19). Most of the app's data-entry lists sit
  // outside a <form>, so being outside one says nothing; the label does.
  if (el instanceof HTMLSelectElement) return LIST_FILTER_WORDS.test(el.getAttribute("aria-label") || el.name || "");
  return false;
}

/** Where a person types: a text box, a text area, an editable region, or a list they choose from. Not a checkbox. */
function isTypingBox(el: Element, type: string): boolean {
  if (isSearchBox(el)) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLSelectElement) return type === "change";
  if (el instanceof HTMLInputElement) return !NOT_TYPED.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

const typed = (e: Event) => {
  const box = e.target;
  if (!(box instanceof Element) || !isTypingBox(box, e.type)) return;
  for (const b of boxes) if (!b.isConnected) boxes.delete(b);
  boxes.add(box);
};
const focused = (e: Event) => {
  const box = e.target;
  if (box instanceof HTMLSelectElement && !listStart.has(box)) listStart.set(box, box.value);
  if ((box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) && !textStart.has(box)) textStart.set(box, box.value);
};

/**
 * Start recording typing on this page; returns the stop function (for a useEffect cleanup). Shared: the listeners are
 * installed once however many watchers ask, and the record is cleared when the last one stops.
 */
export function trackTyping(): () => void {
  if (typeof document === "undefined") return () => {};
  if (users++ === 0) {
    document.addEventListener("input", typed, true);
    document.addEventListener("change", typed, true);
    document.addEventListener("focusin", focused, true);
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (--users > 0) return;
    document.removeEventListener("input", typed, true);
    document.removeEventListener("change", typed, true);
    document.removeEventListener("focusin", focused, true);
    boxes.clear();
    listStart = new WeakMap();
    textStart = new WeakMap();
  };
}

/** Something typed on this page that is still there: the box is still on the page and still holds text (or a choice). */
export function hasUnsentTyping(): boolean {
  // Words the app itself put back in a box after a send that failed (a tapped question the Coach could not answer, a
  // question carried over a new analysis): no input event ever named that box, so it marks itself (cross-exam round 21).
  if (typeof document !== "undefined") {
    // A paid AI answer shown on the page and saved nowhere (a playbook draft, a battlecard, an Ask answer): a reload
    // throws it away and only paying again brings it back, so it holds the update like typed words (supervisor round 58).
    if (document.querySelector('[data-unsent="result"]')) return true;
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-unsent="kept"]')) {
      if ((el.value ?? "").trim()) return true;
    }
  }
  for (const box of boxes) {
    if (!box.isConnected) continue;
    // A list counts while its choice differs from the one it started with, so a list put back, or a form reset after
    // saving, lets the page go. Its start is what it held when first focused; a list changed without ever being focused
    // falls back to its options' defaults.
    if (box instanceof HTMLSelectElement) {
      const start = listStart.get(box);
      if (start !== undefined ? box.value !== start : Array.from(box.options).some((o) => o.selected !== o.defaultSelected)) return true;
      continue;
    }
    if (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) {
      const start = textStart.get(box);
      if (box.value.trim() && (start === undefined || box.value !== start)) return true;
    } else if ((box.textContent ?? "").trim()) return true;
  }
  return false;
}
