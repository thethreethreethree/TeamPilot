/** /api/schedule/upload/propose's maxDuration: how long a reading whose answer was lost may still be going (sweep 2026-12-26). */
export const PROPOSE_MAX_S = 60;

/** The import page's hold key for one reading: the file's text and the hint, as a short hash (the text can be a megabyte). Pure. */
export function proposeKey(csv: string, hint: string): string {
  let h = 5381;
  const s = `${csv}\u0000${hint.trim()}`;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `propose:${s.length}:${h.toString(36)}`;
}

/**
 * One reading's request and hold key, built from the same two inputs (review round 47). The PDF upload's automatic
 * reading sent the file alone and held proposeKey(csv, ""), while Analyze checked proposeKey(csv, hint): with a Context
 * line typed, the hold was not shown and a second paid reading ran (the server's key differed too). Both now send this.
 */
export function proposeRequest(csv: string, hint: string): { key: string; body: string } {
  const contextHint = hint.trim() || undefined;
  return { key: proposeKey(csv, hint), body: JSON.stringify({ csv, contextHint }) };
}
