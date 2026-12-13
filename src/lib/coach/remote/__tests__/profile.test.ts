import { describe, it, expect } from "vitest";
import { closeRate, isGreen, profileHighlights } from "../profile";

/** The Coaching Profile's rules (2026-12-13 revision): earned green, doing well, coaching focus, close rate. */
const e = (id: string, hitRate: number, missedRate: number, gradedIn = 4, maxPoints = 3) => ({ elementId: id, label: id, maxPoints, hitRate, missedRate, gradedIn });

describe("profileHighlights", () => {
  it("doing well = hit 70%+, coaching focus = missed half or more; the middle is in neither", () => {
    const { well, focus } = profileHighlights([e("a", 0.9, 0.1), e("b", 0.75, 0.2), e("c", 0.5, 0.3), e("d", 0.1, 0.8), e("f", 0.3, 0.5)]);
    expect(well.map((x) => x.elementId)).toEqual(["a", "b"]);
    expect(focus.map((x) => x.elementId)).toEqual(["d", "f"]);
  });
  it("needs 2+ graded calls; at most three each; ties go to the bigger element", () => {
    expect(profileHighlights([e("once", 1, 0, 1)]).well).toEqual([]);
    const { focus } = profileHighlights([e("s", 0, 1, 4, 2), e("big", 0, 1, 4, 8), e("m", 0, 1, 4, 4), e("x", 0, 1, 4, 1)]);
    expect(focus.map((x) => x.elementId)).toEqual(["big", "m", "s"]);
  });
});

describe("isGreen and closeRate", () => {
  it("green from 70% of the maximum, never on a zero maximum", () => {
    expect(isGreen(70, 100)).toBe(true);
    expect(isGreen(69.9, 100)).toBe(false);
    expect(isGreen(5, 0)).toBe(false);
  });
  it("close rate is sold of calls with an outcome; none with an outcome is null, not 0%", () => {
    expect(closeRate({ sold: 1, withOutcome: 4 })).toBe(0.25);
    expect(closeRate({ sold: 0, withOutcome: 0 })).toBeNull();
  });
});
