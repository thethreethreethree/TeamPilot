import { describe, it, expect } from "vitest";
import { TRACKER_PACK, PACK_KEYS, packTracker } from "../trackerPack";
import { normalisePhrases } from "../trackers";

/** The ready-made pack (0423, F11.7) must pass every rule a manager's own tracker does — the database checks the key. */
describe("TRACKER_PACK", () => {
  it("each entry's phrases pass the keyword rules, unchanged by normalising", () => {
    for (const t of TRACKER_PACK) expect(normalisePhrases(t.phrases)).toEqual(t.phrases);
  });
  it("keys are unique and match the database check (^[a-z_]{1,40}$); names fit the 60-character limit", () => {
    expect(new Set(PACK_KEYS).size).toBe(TRACKER_PACK.length);
    for (const t of TRACKER_PACK) {
      expect(t.key).toMatch(/^[a-z_]{1,40}$/);
      expect(t.name.length).toBeLessThanOrEqual(60);
    }
  });
  it("economic pressure (C-CS-05) listens to the customer only, and catches their words, not the rep's pricing talk", async () => {
    const { matchTracker } = await import("../trackers");
    const econ = packTracker("economy")!;
    expect(econ.side).toBe("customer");
    const t = { id: "e", name: econ.name, phrases: econ.phrases, side: econ.side } as Parameters<typeof matchTracker>[0];
    const hits = matchTracker(t, [
      { speaker: "customer", text: "Honestly with the economy the way it is, our budget is tight.", startMs: 1000 },
      { speaker: "agent", text: "There's a recession discount if budget is tight.", startMs: 2000 },
      { speaker: "customer", text: "We had layoffs in March.", startMs: 3000 },
      { speaker: "customer", text: "What's the price per month?", startMs: 4000 },
    ] as Parameters<typeof matchTracker>[1]);
    expect(hits.map((h) => h.matched)).toEqual(["the economy", "budget is tight", "layoffs"]);
  });
  it("finds an entry by key; an unknown key is null", () => {
    expect(packTracker("pricing")?.name).toBe("Pricing talk");
    expect(packTracker("nope")).toBeNull();
  });
});
