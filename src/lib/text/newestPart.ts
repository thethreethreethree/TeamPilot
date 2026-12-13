/**
 * Keep the NEWEST part of a long thread for a model prompt (review 2026-12-14).
 *
 * A live support thread grows at its end, and the agent acts on its latest turns, so a size cap must drop the
 * oldest text, not the newest. The cut lands on a line boundary where one exists and says that it happened, so
 * the model never reads a half line or mistakes the window for the whole conversation.
 */
export const EARLIER_OMITTED = "[Earlier messages omitted for length]";

export function newestPart(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const room = Math.max(0, maxChars - EARLIER_OMITTED.length - 1);
  let tail = text.slice(text.length - room);
  const nl = tail.indexOf("\n");
  if (nl >= 0 && nl < tail.length - 1) tail = tail.slice(nl + 1);
  return `${EARLIER_OMITTED}\n${tail}`;
}
