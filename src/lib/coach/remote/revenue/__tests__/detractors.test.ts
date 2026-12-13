import { describe, it, expect } from "vitest";
import { detractorQuestion } from "../detractors";

/** The detractor question (C-DEAL-70). Pinned: customer side only, the contact list with roles, the rep's guess checked first, cited lines only. */
describe("detractorQuestion", () => {
  it("names the contact list and checks the rep's guess first", () => {
    const q = detractorQuestion({ contacts: [{ name: "Dana", role: "decision_maker" }], guess: "  Lee  " });
    expect(q).toContain("- Dana (Decision maker)");
    expect(q).toContain('may be against the deal: "Lee". Check that first');
    expect(q).toMatch(/only people on the customer's side/);
    expect(q).toMatch(/no detractor was found/);
  });
  it("no contacts and no guess are said plainly", () => {
    const q = detractorQuestion({ contacts: [], guess: null });
    expect(q).toContain("- nobody yet");
    expect(q).toContain("The rep hasn't named anyone.");
  });
});
