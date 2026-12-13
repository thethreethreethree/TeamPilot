import { describe, it, expect } from "vitest";
import { coachingInsights, MIN_MANAGERS } from "../coachingInsight";

/** Manager coaching takeaway (C-ENAB-05): against the table's middle; at least 3 managers; nothing for an average record. */
const r = (id: string, feedback: number, listened: number, responseHours: number | null = null) => ({ id, feedback, listened, responseHours });

describe("coachingInsights", () => {
  it("fewer than 3 managers: nothing is said", () => {
    expect(MIN_MANAGERS).toBe(3);
    expect(coachingInsights([r("a", 10, 1), r("b", 1, 10)]).size).toBe(0);
  });
  it("listens a lot but gives little feedback: the one-line pattern", () => {
    const m = coachingInsights([r("a", 1, 12), r("b", 6, 5), r("c", 6, 5), r("d", 8, 4)]);
    expect(m.get("a")).toMatchObject({ line: "Listens to many calls but gives little feedback on them — turning those listens into feedback is the next step." });
  });
  it("strengths and gaps with the numbers behind them; an average record gets nothing", () => {
    const m = coachingInsights([r("a", 12, 5, 1), r("b", 6, 5, 4), r("c", 6, 5, 4), r("d", 2, 1, 9)]);
    expect(m.get("a")!.line).toBe("Gives more feedback than most (12; middle 6), and answers requests faster than most (1 h; middle 4 h).");
    expect(m.get("b")).toBeNull();
    expect(m.get("d")!.line).toBe("Listens to fewer calls than most (1; middle 5), and gives less feedback than most (2; middle 6), and answers requests slower than most (9 h; middle 4 h).");
  });
  it("a small middle never makes a gap out of zero", () => {
    const m = coachingInsights([r("a", 0, 0), r("b", 1, 1), r("c", 1, 1)]);
    expect([...m.values()].every((v) => v === null)).toBe(true);
  });
});
