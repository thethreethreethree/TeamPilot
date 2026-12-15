/**
 * "1 day", "2 days", "1 person", "3 people": a count with its noun, singular for exactly one (audit 2026-12-15).
 * The plural defaults to the singular plus "s"; pass it for irregular nouns.
 */
export function countOf(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
