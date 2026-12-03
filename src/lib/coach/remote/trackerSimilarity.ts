/**
 * Similar-tracker warning (RSS Phase 21; Gong F11.2 "warns on similar existing tracker"). Before a manager saves a
 * tracker, the screen checks it against the company's live trackers and names any that look like the same thing, so two
 * trackers don't quietly split one count. A warning, never a block: the manager decides. Pure.
 *
 * "Similar" = the same name once case, punctuation and plurals are set aside, or most of the smaller tracker's content
 * words also in the other (overlap ≥ SIMILAR_AT over at least two words). Content words drop the common little words
 * and a question's own scaffolding, and fold a plural "-s" and a past "-ed".
 */
export const SIMILAR_AT = 0.6;
const STOP = new Set(
  ("a an and are as at be but by did do does for from had has have he her his i if in is it its me my no not of on or our she so that the their them they this to us was we were what when which who will with you your " +
    // The scaffolding of a question tracker ("did the customer say they're…"), so a question compares on its subject.
    "into until about any some there then than also just customer rep say said mention mentioned talk talked ask asked theyre hasnt dont doesnt isnt cant wont").split(" "),
);
const norm = (w: string) => {
  const one = w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
  return one.length > 4 && one.endsWith("ed") ? one.slice(0, -2) : one; // "locked" and "lock" are one word
};
export function contentWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9' ]+/g, " ")
      .split(/\s+/)
      .map((w) => w.replace(/'s$|'/g, ""))
      .filter((w) => w.length > 1 && !STOP.has(w))
      .map(norm)
      .filter((w) => !STOP.has(w)),
  );
}

export type TrackerLike = { id: string; name: string; phrases: string[] };

export function similarTrackers(draft: { name: string; phrases: string[] }, existing: TrackerLike[]): Array<{ id: string; name: string; score: number }> {
  const dName = [...contentWords(draft.name)].sort().join(" ");
  const dWords = contentWords([draft.name, ...draft.phrases].join(" "));
  const out: Array<{ id: string; name: string; score: number }> = [];
  for (const t of existing) {
    const tName = [...contentWords(t.name)].sort().join(" ");
    if (dName && dName === tName) {
      out.push({ id: t.id, name: t.name, score: 1 });
      continue;
    }
    const tWords = contentWords([t.name, ...t.phrases].join(" "));
    const small = Math.min(dWords.size, tWords.size);
    if (small < 2) continue;
    let shared = 0;
    for (const w of dWords) if (tWords.has(w)) shared += 1;
    const score = shared / small;
    if (score >= SIMILAR_AT) out.push({ id: t.id, name: t.name, score });
  }
  return out.sort((a, b) => b.score - a.score);
}
