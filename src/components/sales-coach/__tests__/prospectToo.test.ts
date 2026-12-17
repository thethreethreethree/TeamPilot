import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Founder edits 2026-11-30 (E3): "Add a space on PROSPECTTOO". The screen read "prospecttoo" — the bold word ran into
 * the next one. Both sentences now write the space out ({" "}), so no whitespace handling can drop it.
 */
describe("the prospect sentence keeps its space", () => {
  it("src/components/sales-coach/StartSessionPanel.tsx", () => {
    const src = readFileSync(join(process.cwd(), "src/components/sales-coach/StartSessionPanel.tsx"), "utf8");
    expect(src).toContain('prospect</strong>{" "}too');
    expect(src).not.toMatch(/prospect<\/strong>too/);
  });
  // The live panel's sentence became a question (review 2026-12-17: how the prospect is heard); its bold word sits
  // after a space and before the question mark, so no word can run into it.
  it("src/components/sales-coach/LiveCoachingPanel.tsx", () => {
    const src = readFileSync(join(process.cwd(), "src/components/sales-coach/LiveCoachingPanel.tsx"), "utf8");
    expect(src).toContain('hear the <strong className="text-primary">prospect</strong>?');
  });
});
