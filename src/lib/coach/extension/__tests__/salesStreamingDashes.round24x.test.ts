import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";

// Cross-exam round 24: the streaming view (extension-sales/content.js stripDashesLive) reads a tight en dash as a range
// only when a DIGIT sits right before it (`(\d[\d,.]*)–`). An amount that ends in a unit ("$40k", "3pm", "9 am") falls
// through to the comma rule, so the forming reply shows two prices or two times ("$40k, $60k") until the final cleaner
// swaps in "$40k to $60k". Months, days, quarters, a double hyphen and a spaced en dash between prices are the same:
// the final cleaner reads them as ranges, the live view as lists. The round-21 comment says a tight en dash between
// two amounts reads "to" mid-stream; the round-23 record says em-dash ranges stream the same as the final text.
const src = readFileSync(join(process.cwd(), "extension-sales", "content.js"), "utf8");
// The live cleaner is a line-for-line mirror of dashRanges.ts since round 24, so its constants come with it.
const fn = src.match(/const LD_CUR[\s\S]*?function stripDashesLive\(text\) \{[\s\S]*?\n {2}\}/);
// eslint-disable-next-line no-new-func
const live = new Function(`${fn![0]}; return stripDashesLive;`)() as (t: string) => string;

describe("round 24: ranges the final cleaner reads as 'to' also stream as 'to'", () => {
  it.each([
    "Plans run $40k–$60k a year.",
    "Free 3pm–4pm Friday.",
    "Call 9 am–5 pm.",
    "Usage grew 2x–3x after launch.",
    "Open Mon–Fri.",
    "Open Mon—Fri.",
    "Pilot Mar–Apr.",
    "Pilot Q1—Q2.",
    "Tickets #4521--#4530.",
    "Win rate 40%--50%.",
    "Seats 10--15.",
    "It is $40 – $60 a seat.",
  ])("%s", (t) => {
    expect(live(t).trim()).toBe(stripAiDashes(t));
  });
});
