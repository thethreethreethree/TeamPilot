import { describe, it, expect } from "vitest";
import { parseRephrase, rephrasePrompt, TONES } from "../rephrase";

/** C-ENG-42: a rewrite keeps the rep's facts. Pinned: a number the rep didn't write is refused; empty, too long or the
 *  same text back is refused; wrapping quotes and fences come off; each tone asks for something different. */
const email = "Hi Sam, the plan is $65 a month for 12 months, and install is free if you sign before March 14.";

describe("parseRephrase", () => {
  it("keeps a rewrite that uses only the rep's numbers, however written", () => {
    expect(parseRephrase("Sam — $65/month for the first 12 months; free install if you sign by March 14.", email)).toBe("Sam — $65/month for the first 12 months; free install if you sign by March 14.");
    expect(parseRephrase('"Sam, $65 a month, 12 months, sign by March 14."', email)).toBe("Sam, $65 a month, 12 months, sign by March 14.");
    expect(parseRephrase("```\nSam, $65 for 12 months, by March 14.\n```", email)).toBe("Sam, $65 for 12 months, by March 14.");
  });
  it("refuses an invented number (a new price, date or discount)", () => {
    expect(parseRephrase("Sam, $59 a month for 12 months, free install before March 14.", email)).toBeNull();
    expect(parseRephrase("Sam, $65 a month for 12 months, 10% off, free install before March 14.", email)).toBeNull();
    expect(parseRephrase("Sam, $65 a month for 24 months.", email)).toBeNull();
  });
  it("refuses empty, unchanged or too-long answers", () => {
    expect(parseRephrase("   ", email)).toBeNull();
    expect(parseRephrase(email, email)).toBeNull();
    expect(parseRephrase("a".repeat(4001), email)).toBeNull();
  });
  it("each tone asks differently, with the email fenced as data", () => {
    const asks = TONES.map((t) => rephrasePrompt(email, t).split("\n")[0]);
    expect(new Set(asks).size).toBe(TONES.length);
    expect(rephrasePrompt(email, "shorter")).toContain(`"""\n${email}\n"""`);
  });
});
