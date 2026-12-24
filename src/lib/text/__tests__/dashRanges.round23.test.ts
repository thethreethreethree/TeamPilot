import { describe, it, expect } from "vitest";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";
import { withoutDashes } from "@/lib/coach/remote/macroMode";

// Cross-exam round 23: meaning changes the round-23 edits to src/lib/text/dashRanges.ts introduced.
const all = (s: string) => [plainBrief(s), stripAiDashes(s), withoutDashes(s)];

// NUM (line 17) now takes "%" without \b, so a percent followed by a tight en dash reads as a range onto ANY number or
// month after it. Round 22 read these as a comma. A percent ranges to a percent ("40%–50%"), never to a count of reps,
// deals or a month; the em-dash rule (line 41) already demands a percent on both sides.
describe("a percent followed by a tight en dash and a count or a month is not a range", () => {
  it.each([
    ["Churn fell 5%–3 reps left in March.", "5% to 3"],
    ["Win rate hit 40%–50 deals closed.", "40% to 50"],
    ["Pipeline grew 12%–March was our best month.", "12% to March"],
  ])("%s", (input, bad) => {
    for (const out of all(input)) expect(out).not.toContain(bad);
  });
  it("still a range when both sides are percents", () => {
    for (const out of all("Up 40%–50% expected.")) expect(out).toContain("40% to 50%");
  });
});

// NEXT_AMOUNT (line 20) accepts "#" after ANY first number, so a count or rank before "#N" becomes a range. The
// supervisor case was a ticket number on both sides ("#4521–#4530").
describe("a plain number before a tight en dash and '#N' is not a ticket range", () => {
  it.each([
    ["We ranked 2–#1 in the region by Q4.", "2 to #1"],
    ["Closed 3–#7 is next on the list.", "3 to #7"],
  ])("%s", (input, bad) => {
    for (const out of all(input)) expect(out).not.toContain(bad);
  });
  it("still a range with a ticket number on both sides", () => {
    for (const out of all("Tickets #4521–#4530 are open.")) expect(out).toContain("#4521 to #4530");
  });
});

// Mutation survivors D7/D9/D10/D12 (round 23): the rules exist but no test pins them.
describe("round 23 survivors: rules with no test", () => {
  it("a minus sign onto a euro or pound amount is kept, not just dollars (D9)", () => {
    for (const out of all("Net: –€5k this quarter.")) expect(out).toContain("-€5k");
    for (const out of all("Cash flow was –£2,000.")) expect(out).toContain("-£2,000");
  });
  it("'down' names a value too (D12)", () => {
    for (const out of all("Margin was down –$5k on the deal.")) expect(out).toContain("-$5k");
  });
  it("a dollar amount before a 3-4 digit range is a price range, not a phone number (D10)", () => {
    for (const out of all("Plans run $100–2000 a month.")) expect(out).toContain("$100 to 2000");
  });
  it("two amounts with DIFFERENT short units across a tight em dash stay a clause (D7)", () => {
    for (const out of all("We hit 2x—5k signups followed.")) expect(out).not.toContain("2x to 5k");
  });
});
