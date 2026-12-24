import { describe, it, expect } from "vitest";
import { plainBrief } from "@/lib/coach/v5/briefText";
import { stripAiDashes } from "@/lib/coach/extension/salesSuggestFormat";
import { withoutDashes } from "@/lib/coach/remote/macroMode";

// Cross-exam round 21: meaning changes left in the shared dash rules (src/lib/text/dashRanges.ts).
const all = (s: string) => [plainBrief(s), stripAiDashes(s), withoutDashes(s)];

describe("a TIGHT em dash is the American clause dash, not a range", () => {
  it("'grew 20%—15 new logos' does not become '20% to 15'", () => {
    for (const out of all("Revenue grew 20%—15 new logos signed.")) expect(out).not.toContain("20% to 15");
  });
  it("'In 2023—40 reps left' does not become a year range '2023-40'", () => {
    for (const out of all("In 2023—40 reps left.")) expect(out).not.toContain("2023-40");
  });
});

describe("a range whose first amount carries a unit the list does not know stays a range", () => {
  it.each([
    ["Valuation $1B–$2B.", "$1B to $2B"],
    ["ROI of 3x–5x.", "3x to 5x"],
    ["Takes 2hrs–3hrs.", "2hrs to 3hrs"],
  ])("%s", (input, want) => {
    for (const out of all(input)) expect(out).toContain(want);
  });
});

describe("a range whose second amount starts with a currency the list does not know stays a range", () => {
  it.each([
    ["Budget USD 40–USD 60 a seat.", "USD 40 to USD 60"],
    ["Budget ₩40,000–₩60,000 a seat.", "₩40,000 to ₩60,000"],
  ])("%s", (input, want) => {
    for (const out of all(input)) expect(out).toContain(want);
  });
});

describe("a spaced EN dash between two amounts is still a range", () => {
  it("'$40 – $60 per seat' does not become two prices", () => {
    for (const out of all("Budget is $40 – $60 per seat.")) expect(out).not.toContain("$40, $60");
  });
});

describe("a phone number written with en dashes", () => {
  it("is not read as two ranges", () => {
    for (const out of all("Call back at 415–555–0123 tomorrow.")) expect(out).not.toContain("to 555 to");
  });
});

describe("a dash with a space before it and none after is a clause dash, not a minus sign", () => {
  it("'grew 20% —15 new logos' does not say minus fifteen", () => {
    for (const out of all("Revenue grew 20% —15 new logos.")) expect(out).not.toContain("-15");
  });
});

describe("a sign-off line is not a list item", () => {
  it("'— Sarah' under 'Thanks,' in a reply is not turned into '• Sarah'", () => {
    expect(stripAiDashes("Thanks for your time.\n— Sarah")).not.toContain("• Sarah");
  });
});

describe("a real comma after an abbreviation survives the customer-facing cleaner", () => {
  it("'U.S., Canada' keeps its comma (fixed in plainBrief in round 19, not in stripAiDashes)", () => {
    expect(stripAiDashes("We ship to the U.S., Canada and Mexico.")).toBe("We ship to the U.S., Canada and Mexico.");
  });
});

describe("a markdown rule line in a brief leaves no stray comma", () => {
  it("'---' between sections", () => {
    expect(plainBrief("Summary here.\n---\nNext steps here.")).not.toMatch(/^,$/m);
  });
});

describe("a fiscal year written short keeps its hyphen", () => {
  it("'FY2024–25' reads like '2024–25' does", () => {
    for (const out of all("Plan for FY2024–25.")) expect(out).toContain("FY2024-25");
  });
});

describe("the URL placeholder", () => {
  it("text that already contains the placeholder byte and a digit is not swapped for a link", () => {
    expect(plainBrief("Ref \u00010\u0001 then https://x.io")).not.toBe("Ref https://x.io then https://x.io");
  });
});
