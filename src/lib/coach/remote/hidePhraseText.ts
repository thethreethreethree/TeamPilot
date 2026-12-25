/**
 * How a hide phrase is compared (0337): case, curly apostrophes and runs of spaces do not count. One definition, used by
 * the matcher, the add route's duplicate check and the panel's re-read after a lost answer, so the three never disagree
 * about whether two phrases are the same (sweep 2026-12-25). Pure; no server imports, so the browser can use it.
 */
export const normHidePhrase = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

/** Whether two phrases match the same calls. */
export const sameHidePhrase = (a: string, b: string) => normHidePhrase(a) === normHidePhrase(b);
