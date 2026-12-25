/** /api/schedule/upload/propose's maxDuration: how long a reading whose answer was lost may still be going (sweep 2026-12-26). */
export const PROPOSE_MAX_S = 60;

/** The import page's hold key for one reading: the file's text and the hint, as a short hash (the text can be a megabyte). Pure. */
export function proposeKey(csv: string, hint: string): string {
  let h = 5381;
  const s = `${csv}\u0000${hint.trim()}`;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `propose:${s.length}:${h.toString(36)}`;
}
