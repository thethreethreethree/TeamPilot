/**
 * A line, call, record, item or tracker number the model gave, read like Number() but strict: only a whole number, or a string of digits, counts.
 * Number(null), Number(""), Number(false) are 0 and Number(true) is 1, and transcript lines are numbered from 0,
 * so a cite that names no line would otherwise land on line 0 or 1 (cross-exam round 58), and "0x2" or "1e0"
 * would read as a call number (cross-exam round 59). Anything else is NaN,
 * which every caller's Number.isInteger check already drops. Pure.
 */
export function seqNumber(v: unknown): number {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : NaN;
  if (typeof v === "string" && /^\s*\d+\s*$/.test(v)) return Number(v);
  return NaN;
}
