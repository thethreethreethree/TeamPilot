import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";

// Cross-exam round 23: what the Sales Coach panel shows mid-stream (extension-sales/content.js stripDashesLive, ~line 488)
// against the final cleaner it is replaced by. The live copy reads every tight en dash after a number as "to" and knows
// only $€£¥₹, so a phone number flashes as a range, and a loss in ₩/A$ flashes as a gain, before the final text corrects
// it. The rep may already be reading (or copying from the screen) when it changes.
const src = readFileSync(join(process.cwd(), "extension-sales", "content.js"), "utf8");
const fn = src.match(/const LD_CUR[\s\S]*?function stripDashesLive\(text\) \{[\s\S]*?\n  \}/);
// eslint-disable-next-line no-new-func
const live = new Function(`${fn![0]}; return stripDashesLive;`)() as (t: string) => string;

describe("round 23: the forming reply reads amounts as the final one does", () => {
  it.each([
    "Call me on 555–1234 today.",
    "Call 555–123–4567 after lunch.",
    "Net: –₩5000 this quarter.",
    "Net: –A$5k this quarter.",
    "Call 555–1234.",
  ])("%s", (t) => {
    expect(live(t)).toBe(stripAiDashes(t));
  });
});

// Round 23 fix (supervisor improvement 3 and mutation survivor l-pct): em-dash ranges between two of the same kind, and
// the clauses that are not ranges, read the same mid-stream as in the final text.
describe("round 23 fix: em-dash ranges and percent clauses read the same mid-stream", () => {
  it.each([
    "We can go from $50—$45 a seat.",
    "Win rate is 40%—50% this quarter.",
    "Usage grew 2x—3x after launch.",
    "Tickets #4521—#4530 are closed.",
    "Free from 3pm—4pm on Friday.",
    "Seats 10—15 are open.",
    "In 2023—40 reps left.",
    "Churn fell 5%–3 reps left in March.",
    "Win rate hit 40%–50 deals closed.",
    "We ranked 2–#1 in the region.",
    "Pricing: $40k — $10k up front.",
  ])("%s", (t) => {
    expect(live(t)).toBe(stripAiDashes(t));
  });
});
