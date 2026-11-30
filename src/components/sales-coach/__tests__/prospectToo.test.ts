import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Founder edits 2026-11-30 (E3): "Add a space on PROSPECTTOO". The screen read "prospecttoo" — the bold word ran into
 * the next one. Both sentences now write the space out ({" "}), so no whitespace handling can drop it.
 */
describe("the prospect sentence keeps its space", () => {
  it.each([
    ["src/components/sales-coach/StartSessionPanel.tsx"],
    ["src/components/sales-coach/LiveCoachingPanel.tsx"],
  ])("%s", (file) => {
    const src = readFileSync(join(process.cwd(), file), "utf8");
    expect(src).toContain('prospect</strong>{" "}too');
    expect(src).not.toMatch(/prospect<\/strong>too/);
  });
});
