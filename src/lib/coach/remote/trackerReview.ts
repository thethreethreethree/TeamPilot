/**
 * Tracker hit review (0483; Gong gap C-CI-53). A manager marks a hit right or wrong; the newest review of a hit is its
 * verdict (append-only — a changed mind is a new row). A tracker's accuracy is the share of its reviewed hits marked
 * right, shown only from MIN_REVIEWED reviewed hits — before that it is a count, never a percentage read off two marks.
 * Pure, so the rule is tested.
 */
export const MIN_REVIEWED = 5;
export type Verdict = "right" | "wrong";

/** Each hit's verdict: its newest review by id. */
export function latestVerdicts(rows: Array<{ id: number; hit_id: number | string; verdict: string }>): Map<string, Verdict> {
  const best = new Map<string, { id: number; v: Verdict }>();
  for (const r of rows) {
    if (r.verdict !== "right" && r.verdict !== "wrong") continue;
    const k = String(r.hit_id);
    const have = best.get(k);
    if (!have || Number(r.id) > have.id) best.set(k, { id: Number(r.id), v: r.verdict });
  }
  return new Map([...best].map(([k, x]) => [k, x.v]));
}

export type Accuracy = { reviewed: number; right: number; wrong: number; rate: number | null };
export function accuracy(verdicts: Map<string, Verdict>): Accuracy {
  let right = 0, wrong = 0;
  for (const v of verdicts.values()) {
    if (v === "right") right += 1;
    else wrong += 1;
  }
  const reviewed = right + wrong;
  return { reviewed, right, wrong, rate: reviewed >= MIN_REVIEWED ? right / reviewed : null };
}

/** The line said about a tracker's accuracy. */
export function accuracyWords(a: Accuracy): string {
  if (a.reviewed === 0) return "No hits reviewed yet. Mark a few right or wrong to measure how accurate this tracker is.";
  if (a.rate === null) return `${a.reviewed} of ${MIN_REVIEWED} hits reviewed — review ${MIN_REVIEWED - a.reviewed} more to see its accuracy.`;
  const pct = Math.round(a.rate * 100);
  const hint = a.rate < 0.7 ? " Many catches are wrong — tighten its phrases or switch the wrong ones to another tracker." : "";
  return `Right on ${a.right} of ${a.reviewed} reviewed hits (${pct}%).${hint}`;
}
