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
  it("finds an entry by key; an unknown key is null", () => {
    expect(packTracker("pricing")?.name).toBe("Pricing talk");
    expect(packTracker("nope")).toBeNull();
  });
});
