import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";

// Cross-exam round 25, mutation survivor s-ld-nul: the live cleaner's first step (drop any NUL the text already carries,
// because NUL is the cleaner's own marker for "this comma replaced a dash") can be removed with every parity test green,
// since no corpus sentence holds a NUL. Without it a NUL in the streamed text is read as one of the cleaner's own
// markers, and the live view tidies a real comma the final text keeps. These hold the live view to the final reading.
const src = readFileSync(join(process.cwd(), "extension-sales", "content.js"), "utf8");
const fn = src.match(/const LD_CUR[\s\S]*?function stripDashesLive\(text\) \{[\s\S]*?\n {2}\}/);
// eslint-disable-next-line no-new-func
const live = new Function(`${fn![0]}; return stripDashesLive;`)() as (t: string) => string;

describe("round 25: the live cleaner drops a NUL the way the final one does", () => {
  it.each([
    "Done.\u0000, see you Friday.",
    "Sure\u0000, — happy to.",
    "Fair point\u0000 — let me check.",
  ])("%j", (t) => {
    expect(live(t).trim()).toBe(stripAiDashes(t));
  });
});

// Cross-exam round 25, mutation survivors on the round-24 mirror lines (each case fails when its line is mutated):
//  s-ld-bullet      the line-start list dash ("— annual billing" -> "• annual billing")
//  s-ld-spaces      the final collapse of doubled spaces
//  s-ld-price-unit  a price with a letter unit in a tight em-dash range ("$40ea—$60ea")
//  s-ld-period-fy   a fiscal-year range written with an em dash ("FY24—FY25")
//  s-ld-day-tues    "Tues" as a day ("Tues–Fri")
//  s-ld-localphone-lb  "$500–1500" (a price, not a phone number)
//  s-ld-shortyear-la   "2023–24.5" (a decimal, not a short year)
describe("round 25: mirror lines no parity sentence exercised", () => {
  it.each([
    "Two options:\n— annual billing\n— monthly billing",
    "The price is  fair — and it holds.",
    "Seats run $40ea—$60ea depending on volume.",
    "Budget is set for FY24—FY25.",
    "Open Tues–Fri only.",
    // s-ld-localphone-lb: a price before a 3-4 digit range is not a local phone number
    "Plans cost $500–1500 a month.",
    // s-ld-shortyear-la: a year onto a decimal is not a short year
    "Rates moved 2023–24.5 points.",
  ])("%j", (t) => {
    expect(live(t).trim()).toBe(stripAiDashes(t));
  });
});
