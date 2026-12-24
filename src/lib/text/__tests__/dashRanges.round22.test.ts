import { describe, it, expect } from "vitest";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";
import { withoutDashes } from "@/lib/coach/remote/macroMode";

// Cross-exam round 22: meaning changes still left in src/lib/text/dashRanges.ts.
const all = (s: string) => [plainBrief(s), stripAiDashes(s), withoutDashes(s)];

describe("a TIGHT en dash between two percents is a range (the common way to write one)", () => {
  it.each([
    ["Up 40%–50% expected.", "40% to 50%"],
    ["Discount 10%–15%.", "10% to 15%"],
  ])("%s", (input, want) => {
    for (const out of all(input)) expect(out).toContain(want);
  });
});

describe("a minus sign written straight onto a price is kept (a loss must not read as a gain)", () => {
  it.each([
    ["Net: –$5k this quarter.", "-$5k"],
    ["Cash flow was –$5k.", "-$5k"],
    ["Loss (–$2M) booked.", "-$2M"],
  ])("%s", (input, want) => {
    for (const out of all(input)) expect(out).toContain(want);
  });
});

describe("a seven-digit phone number at the end of a sentence or before a comma is not a range", () => {
  it.each([
    ["Call me on 555–1234.", "555-1234"],
    ["Call me on 555–1234, thanks.", "555-1234"],
    ["Office (555) 123–4567.", "123-4567"],
  ])("%s", (input, want) => {
    for (const out of all(input)) {
      expect(out).toContain(want);
      expect(out).not.toContain(" to ");
    }
  });
});

describe("supervisor round 22: ticket numbers and same-unit amounts are ranges", () => {
  it.each([
    ["Ticket #4521–#4530 are open.", "#4521 to #4530"],
    ["Grew 2x—3x last year.", "2x to 3x"],
    ["Takes 4hrs—6hrs.", "4hrs to 6hrs"],
  ])("%s", (input, want) => {
    for (const out of all(input)) expect(out).toContain(want);
  });
  it("two different units joined by an em dash stay a clause dash", () => {
    for (const out of all("Used 2x—3 reps left.")) expect(out).not.toContain(" to ");
  });
});

describe("a minus after a value word is kept (mutation survivor M3)", () => {
  it.each([
    ["Margin was –3% this month.", "-3%"],
    ["Churn is –2 net.", "-2"],
  ])("%s", (input, want) => {
    for (const out of all(input)) expect(out).toContain(want);
  });
});
