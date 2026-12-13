import { describe, it, expect } from "vitest";
import { EARLIER_OMITTED, newestPart } from "../newestPart";

describe("newestPart", () => {
  it("returns short text unchanged", () => {
    expect(newestPart("Customer: hi\nAgent: hello", 100)).toBe("Customer: hi\nAgent: hello");
  });

  it("keeps the newest lines, says the rest was omitted, and stays within the cap", () => {
    const lines = Array.from({ length: 200 }, (_, i) => `Customer: message ${i}`);
    const out = newestPart(lines.join("\n"), 500);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out.startsWith(EARLIER_OMITTED)).toBe(true);
    expect(out.endsWith("Customer: message 199")).toBe(true);
    expect(out).not.toContain("message 0\n");
    // The first kept line is whole, not cut mid-line.
    expect(out.split("\n")[1]).toMatch(/^Customer: message \d+$/);
  });
});
