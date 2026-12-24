import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";

// What the Sales Coach panel shows while a Suggested Response streams (extension-sales/content.js stripDashesLive),
// taken from the shipped script. It must read amounts the way the final cleaner does, so the reply does not change
// meaning when the cleaned version replaces it (mutation survivor M24, round 22).
const src = readFileSync(join(process.cwd(), "extension-sales", "content.js"), "utf8");
const fn = src.match(/const LD_CUR[\s\S]*?function stripDashesLive\(text\) \{[\s\S]*?\n  \}/);
// eslint-disable-next-line no-new-func
const live = new Function(`${fn![0]}; return stripDashesLive;`)() as (t: string) => string;

describe("streaming dash wording", () => {
  it.each([
    ["10–15 seats at $40–$60", "10 to 15 seats at $40 to $60"],
    ["Up 40%–50%", "Up 40% to 50%"],
    ["Net: –$5k this quarter", "Net: -$5k this quarter"],
    ["Margin was –3%", "Margin was -3%"],
    ["Fair point — let me check", "Fair point, let me check"],
  ])("%s", (input, want) => {
    expect(live(input)).toBe(want);
  });
  it("the minus and range readings agree with the final cleaner", () => {
    for (const t of ["Net: –$5k this quarter.", "10–15 seats.", "Margin was –3%."]) {
      expect(live(t)).toBe(stripAiDashes(t));
    }
  });
});
