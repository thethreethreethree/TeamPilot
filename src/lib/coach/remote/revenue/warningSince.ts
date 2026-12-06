/**
 * Revenue R17a (Gong F20.5, "when a warning was raised"): from the nightly snapshots (0382, one row per deal per day,
 * its warning reasons), how long each warning the deal has NOW has been there.
 *
 * It claims only what the record shows. Walking back from last night's snapshot, a warning's run continues while each
 * earlier snapshot is the previous calendar day and still has it; a missing night ends the run (we didn't look that
 * day), so the answer reads "on every nightly check since <day>", never "since <day>" alone. A warning the deal has
 * now that last night's snapshot doesn't is "new today". If the newest snapshot isn't from last night or today, the
 * record is stale and nothing is claimed (null). Pure, so each branch is tested.
 */
export type Snapshot = { day: string; reasons: string[] };
export type Since = { kind: "since"; day: string } | { kind: "new_today" } | null;

const prevDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};

/** `today` is the company's day (YYYY-MM-DD), the same day the nightly job writes for. */
export function warningSince(current: string[], snapshots: Snapshot[], today: string): Record<string, Since> {
  const byDay = new Map(snapshots.map((s) => [s.day, new Set(s.reasons)]));
  const newest = [...byDay.keys()].sort().at(-1) ?? null;
  const out: Record<string, Since> = {};
  for (const r of current) {
    if (!newest || (newest !== today && newest !== prevDay(today))) {
      out[r] = null;
      continue;
    }
    if (!byDay.get(newest)!.has(r)) {
      out[r] = { kind: "new_today" };
      continue;
    }
    let start = newest;
    for (let d = prevDay(newest); byDay.get(d)?.has(r); d = prevDay(d)) start = d;
    out[r] = { kind: "since", day: start };
  }
  return out;
}
