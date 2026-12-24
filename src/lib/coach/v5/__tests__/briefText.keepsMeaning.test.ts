import { describe, it, expect } from "vitest";
import { plainBrief } from "../briefText";

// Cross-exam: plainBrief runs on every brief on the way OUT (old briefs, MacroCallView/SessionDetailView/SessionCoachTools)
// and on the way IN. It must not change what a legitimate brief SAYS.
describe("plainBrief keeps what a legitimate brief says (cross-exam round 19)", () => {
  it("a numeric range with an en dash stays a range (not a list of two numbers)", () => {
    expect(plainBrief("He wants 3–5 reps by March.")).not.toContain("3, 5");
  });
  it("a time range stays a time range", () => {
    expect(plainBrief("Call back Tuesday 10–11am.")).not.toContain("10, 11am");
  });
  it("a price range stays a price range", () => {
    expect(plainBrief("Budget is $5k–$8k a month.")).not.toContain("$5k, $8k");
  });
  it("a line starting with #1 keeps its number sign meaning", () => {
    expect(plainBrief("#1 concern is price.")).toBe("#1 concern is price.");
  });
  it("'e.g.,' and 'U.S.,' keep their comma", () => {
    expect(plainBrief("They sell in the U.S., Canada and Mexico.")).toBe("They sell in the U.S., Canada and Mexico.");
  });
  it("a URL with a double hyphen is not rewritten", () => {
    expect(plainBrief("Their site is https://acme.com/gate--pro")).toBe("Their site is https://acme.com/gate--pro");
  });
});

describe("ranges read as 'to' (supervisor round 19)", () => {
  it("seats, prices and months", () => {
    expect(plainBrief("Maria needs 10–15 seats at $40–$60 per seat, starting Jan–Mar.")).toBe("Maria needs 10 to 15 seats at $40 to $60 per seat, starting Jan to Mar.");
  });
  it("weekdays and a percent range", () => {
    expect(plainBrief("Available Mon–Fri, expects 5%—10% growth.")).toBe("Available Mon to Fri, expects 5% to 10% growth.");
  });
  it("an AI dash between words still becomes a comma, and a plain hyphen is left alone", () => {
    expect(plainBrief("Strong fit — needs a day-to-day owner.")).toBe("Strong fit, needs a day-to-day owner.");
  });
});

// Supervisor round 20: a spaced clause dash, or a word that starts like a month or a day, is not a range. Each of these
// came out of the old cleaner saying something the call never said.
describe("a clause dash is never read as a range (supervisor round 20)", () => {
  it.each([
    ["Revenue grew 20% — 15 new logos this quarter.", "Revenue grew 20%, 15 new logos this quarter."],
    ["Pricing: $40k — $10k up front", "Pricing: $40k, $10k up front"],
    ["Spoke with Mark — 30 seats needed.", "Spoke with Mark, 30 seats needed."],
    ["Next step: Decision — 2 weeks out.", "Next step: Decision, 2 weeks out."],
    ["Marketing — 40% of the budget.", "Marketing, 40% of the budget."],
    ["Budget approved in March — 40 seats.", "Budget approved in March, 40 seats."],
    ["Wedding — Friday is out.", "Wedding, Friday is out."],
    ["Spoke to Janet–Maybe next week.", "Spoke to Janet, Maybe next week."],
    ["The 2024–25 budget", "The 2024-25 budget"],
    ["Jan 3–Mar 5", "Jan 3 to Mar 5"],
    ["March–June rollout", "March to June rollout"],
    ["Monday–Friday", "Monday to Friday"],
  ])("%s", (input, out) => {
    expect(plainBrief(input)).toBe(out);
  });
});

// Cross-exam round 20: a dash straight after a colon goes, with no comma left behind.
describe("a dash after a colon", () => {
  it("leaves only the colon", () => {
    expect(plainBrief("Next step: — call Ben on Friday.")).toBe("Next step: call Ben on Friday.");
  });
});

