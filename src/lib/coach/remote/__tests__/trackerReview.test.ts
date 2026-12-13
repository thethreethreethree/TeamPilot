import { describe, it, expect } from "vitest";
import { accuracy, accuracyWords, latestVerdicts, MIN_REVIEWED } from "../trackerReview";

/** Tracker hit review (0483, C-CI-53). Pinned: the newest mark is a hit's verdict; accuracy only from 5 reviewed hits. */
describe("trackerReview", () => {
  it("the newest review of a hit wins; unknown verdicts are ignored", () => {
    const v = latestVerdicts([{ id: 1, hit_id: 7, verdict: "wrong" }, { id: 3, hit_id: 7, verdict: "right" }, { id: 2, hit_id: 8, verdict: "wrong" }, { id: 4, hit_id: 9, verdict: "maybe" }]);
    expect([...v]).toEqual([["7", "right"], ["8", "wrong"]]);
  });
  it("accuracy is a count below 5 reviewed hits, a share from 5", () => {
    const few = accuracy(new Map([["1", "right"], ["2", "wrong"]]));
    expect(few).toEqual({ reviewed: 2, right: 1, wrong: 1, rate: null });
    expect(accuracyWords(few)).toMatch(/2 of 5 hits reviewed — review 3 more/);
    const five = accuracy(new Map(Array.from({ length: MIN_REVIEWED }, (_, i) => [String(i), i < 4 ? "right" : "wrong"] as [string, "right" | "wrong"])));
    expect(five.rate).toBe(0.8);
    expect(accuracyWords(five)).toBe("Right on 4 of 5 reviewed hits (80%).");
  });
  it("a tracker wrong often says so; none reviewed says how to start", () => {
    const bad = accuracy(new Map([["1", "right"], ["2", "wrong"], ["3", "wrong"], ["4", "wrong"], ["5", "right"]]));
    expect(accuracyWords(bad)).toMatch(/\(40%\)\. Many catches are wrong/);
    expect(accuracyWords(accuracy(new Map()))).toMatch(/^No hits reviewed yet/);
  });
});
