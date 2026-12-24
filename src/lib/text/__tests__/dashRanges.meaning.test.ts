import { describe, it, expect } from "vitest";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";

// Cross-exam round 20 (converted from its tests): the range rule must not change what a sentence says, through either
// cleaner (the call brief and the Sales Coach suggested reply).
describe("a word that only begins like a month or a day is not a range", () => {
  it.each([
    ["Mark — 30 minutes on pricing.", "Mark to 30"],
    ["Maybe — 2 more seats later.", "Maybe to 2"],
    ["Decision — 2 weeks out.", "Decision to 2"],
    ["Sunil — Saturday works.", "Sunil to Saturday"],
    ["Ask Sunil–Saturday is fine.", "Sunil to Saturday"],
  ])("%s", (input, wrong) => {
    expect(plainBrief(input)).not.toContain(wrong);
    expect(stripAiDashes(input)).not.toContain(wrong);
  });
});

describe("a spaced dash between two numbers is a pause", () => {
  it("years and versions", () => {
    expect(plainBrief("In 2023 — 40 reps left.")).toBe("In 2023, 40 reps left.");
    expect(plainBrief("Version 2.0 — 3 new features.")).toBe("Version 2.0, 3 new features.");
  });
});

describe("a minus sign and a list mark written as dashes", () => {
  it("'Margin: –3%' keeps its sign, and 'to –5' is not 'to, 5'", () => {
    expect(plainBrief("Margin: –3% last quarter.")).toBe("Margin: -3% last quarter.");
    expect(stripAiDashes("It fell to –5 points.")).toBe("It fell to -5 points.");
  });
  it("a dash at a line start is a list mark, not a comma", () => {
    expect(plainBrief("Next steps:\n— send the quote\n– book the demo")).toBe("Next steps:\n• send the quote\n• book the demo");
  });
});

describe("a web address is left exactly as written", () => {
  it("underscores, asterisks and dashes inside a link survive", () => {
    expect(plainBrief("See **this** https://x.com/a__b__c — for details.")).toBe("See this https://x.com/a__b__c, for details.");
    expect(plainBrief("Docs at https://x.com/**/a--b")).toBe("Docs at https://x.com/**/a--b");
  });
});

describe("ranges in quarters, fiscal years and other currencies stay ranges", () => {
  it.each([
    ["Covers Q1–Q4 this year.", "Covers Q1 to Q4 this year."],
    ["Plan for FY25–FY27.", "Plan for FY25 to FY27."],
    ["Price ¥100–¥200 per seat.", "Price ¥100 to ¥200 per seat."],
    ["Around A$40–A$60 a month.", "Around A$40 to A$60 a month."],
    ["Needs 10--15 seats.", "Needs 10 to 15 seats."],
  ])("%s", (input, out) => {
    expect(plainBrief(input)).toBe(out);
    expect(stripAiDashes(input)).toBe(out);
  });
});

// Supervisor round 21 and the dash mutants the round-21 cross-exam found untested.
describe("round 21: what a sentence says survives both cleaners", () => {
  it.each([
    ["Revenue grew 20% —15 new logos.", "-15"],
    ["Call 555–1234 after lunch.", "555 to 1234"],
    ["In 2023—40 reps left.", "2023 to 40"],
    ["Revenue grew 20%—15 new logos.", "20% to 15"],
    ["Ask Marketing–May is booked.", "Marketing to May"],
    ["We need 10–Marketing to sign off.", "10 to Marketing"],
  ])("%s", (input, wrong) => {
    expect(plainBrief(input)).not.toContain(wrong);
    expect(stripAiDashes(input)).not.toContain(wrong);
  });

  it.each([
    ["Open 9am–5pm daily.", "9am to 5pm"],
    ["A loss (–5%) last year.", "(-5%)"],
    ["Plan for 2024–25.", "2024-25"],
    ["Seats 10—15 at $40—$60.", "10 to 15 at $40 to $60"],
  ])("%s", (input, want) => {
    expect(plainBrief(input)).toContain(want);
    expect(stripAiDashes(input)).toContain(want);
  });

  it("a year range is only a year and the next one, in this century or the last", () => {
    expect(plainBrief("Moved 2024–31 units.")).not.toContain("2024-31");
    expect(plainBrief("Around 1824–25.")).not.toContain("1824-25");
    expect(plainBrief("Score 2024–25.5 points.")).not.toContain("2024-25.5");
  });

  it("bold around a web address leaves no markers, and a full stop after a link stays outside it", () => {
    expect(plainBrief("**See https://acme.com/pricing**")).toBe("See https://acme.com/pricing");
    expect(plainBrief("Read https://acme.com/a_b.")).toBe("Read https://acme.com/a_b.");
  });

  it("a sign-off keeps its name and loses its dash; a reply line that is a sentence is not a sign-off", () => {
    expect(stripAiDashes("Thanks for your time.\n— Sarah Lee")).toBe("Thanks for your time.\nSarah Lee");
    expect(stripAiDashes("Thanks.\n— we can start Monday if that works")).not.toMatch(/^we can start/m);
  });

  it("only a comma that replaced a dash is tidied; real commas stay", () => {
    expect(stripAiDashes("Acme Inc., Beta LLC — both signed.")).toBe("Acme Inc., Beta LLC, both signed.");
  });
});
