/**
 * Marks the page as holding a paid AI answer that is saved nowhere, while `shown` is true. hasUnsentTyping() counts the
 * mark, so the automatic update reload and the signed-out redirect wait for it as they wait for typed words, instead of
 * throwing away an answer that costs a second run to get back (supervisor round 58).
 */
export function UnsavedResult({ shown }: { shown: boolean }) {
  return shown ? <span hidden data-unsent="result" /> : null;
}
