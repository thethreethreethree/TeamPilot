import { describe, it, expect } from "vitest";
import { currentTitles, labelKey, withTitles } from "../topicTitles";

/** The company's topic titles (0484, C-CI-56). Pinned: newest per label wins; null returns the AI's label; the AI's label is kept. */
describe("topicTitles", () => {
  it("the newest title per label wins, case ignored; a null title is the AI's label again", () => {
    const t = currentTitles([{ id: 1, ai_label: "pricing", title: "Money" }, { id: 3, ai_label: "pricing", title: "Commercials" }, { id: 2, ai_label: "next steps", title: "Close plan" }, { id: 4, ai_label: "next steps", title: null }]);
    expect([...t]).toEqual([["pricing", "Commercials"]]);
    expect(labelKey("  Pricing ")).toBe("pricing");
  });
  it("sections show the title and keep the AI's label", () => {
    const out = withTitles([{ label: "Pricing", share: 1 }, { label: "Introductions", share: 0 }], new Map([["pricing", "Commercials"]]));
    expect(out).toEqual([{ label: "Commercials", aiLabel: "Pricing", share: 1 }, { label: "Introductions", aiLabel: "Introductions", share: 0 }]);
  });
});
