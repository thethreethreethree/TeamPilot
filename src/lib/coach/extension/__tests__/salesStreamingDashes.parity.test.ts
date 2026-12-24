import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";

// Supervisor round 24: the streaming view's dash cleaner (extension-sales/content.js stripDashesLive) was a hand-picked
// subset of the final one and drifted three rounds running ("9am–5pm, Mon–Fri" showed as "9am, 5pm, Mon, Fri" while the
// reply formed). It is now a line-for-line mirror; this corpus holds the two to the same reading of every sentence.
const src = readFileSync(join(process.cwd(), "extension-sales", "content.js"), "utf8");
const fn = src.match(/const LD_CUR[\s\S]*?function stripDashesLive\(text\) \{[\s\S]*?\n {2}\}/);
// eslint-disable-next-line no-new-func
const live = new Function(`${fn![0]}; return stripDashesLive;`)() as (t: string) => string;

const CORPUS = [
  "Calls 9am–5pm, Mon–Fri.",
  "We can start Q1–Q2 and review in FY24–FY25.",
  "Open Jan–Mar, closed Sept–Oct.",
  "Seats run 10–15 at $40–$60 each.",
  "Pricing: €1.2k–€1.8k a month.",
  "Up 40%–50% since spring.",
  "Tickets #4521–#4530 are yours.",
  "Call me on 555–1234.",
  "Call me on 415–555–1234 any time.",
  "The 2024–25 plan is ready.",
  "Revenue grew 20%—15 new logos joined.",
  "In 2023—40 reps left.",
  "Grew 2x—3x after launch.",
  "Net: –$5k this quarter.",
  "Margin was –3% last month.",
  "Fair point — let me check with finance.",
  "Happy to help -- just send the list.",
  "That works—see you Thursday.",
  "— Sam",
  "Thanks again.\n— Priya Shah",
  "From 3pm—4pm works.",
  "USD 40–USD 60 per seat.",
  "Option A – or option B – both work.",
  "$40 – $60 is the range.",
  "Pricing: $40k — $10k up front.",
  "Mark—Marketing will call.",
  "Weekdays Mon—Fri, weekends off.",
  "Between 10 k–20 k users.",
  "Down –12 points.",
  "We ranked 2–#1 in the region.",
  "Targets Q1—Q2 then H1—H2.",
  "Done. — see you Friday.",
  "Sure, — happy to.",
  "Send it — .",
];

describe("the streaming view reads every sentence the way the final text does", () => {
  it.each(CORPUS)("%s", (t) => {
    expect(live(t).trim()).toBe(stripAiDashes(t));
  });
});
