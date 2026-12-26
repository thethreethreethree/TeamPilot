import { describe, it, expect } from "vitest";
import { draftQuestion, draftText } from "../draft";

/** E32: the draft question says who writes to whom (A39), carries the template, and the answer loses its citation marks. */
describe("draftQuestion", () => {
  it("anchors the sender and the recipient and carries the template", () => {
    const q = draftQuestion({ contactName: "Dana Smith", contactTitle: "VP Sales", subject: "Following up, Dana", text: "Hi Dana,\nthanks" });
    expect(q).toContain("AS the rep (the person who sends and signs it) TO Dana Smith (VP Sales), who is the customer");
    expect(q).toContain("never to the rep");
    expect(q).toContain("Subject: Following up, Dana");
    expect(q).toContain("Hi Dana,\nthanks");
    expect(q).toMatch(/Never invent a price, date, name or promise/);
  });
  it("no name on the contact: 'the customer', never a blank", () => {
    expect(draftQuestion({ contactName: null, contactTitle: null, subject: "Hi", text: "" })).toContain("TO the customer, who is the customer");
  });
});

describe("draftText", () => {
  it("removes citation marks and tidies spacing", () => {
    expect(draftText("Hi Dana,\n\nThanks for the call [3]. You asked about price [4, 5] and timing [6–7].  \n\n\n\nBest,\nRae")).toBe("Hi Dana,\n\nThanks for the call. You asked about price and timing.\n\nBest,\nRae");
  });
  it("keeps bracketed words that aren't citations", () => {
    expect(draftText("See [attached] notes.")).toBe("See [attached] notes.");
  });
});

describe("openedLine (C-ENG-20)", () => {
  it("names at most five pieces, most recently opened first, quoted as data with the day only; none gives no line", async () => {
    const { openedLine, DRAFT_OPENED_MAX } = await import("../draft");
    expect(openedLine([])).toBeNull();
    const many = Array.from({ length: 7 }, (_, i) => ({ name: `Deck ${i}`, lastOpen: `2026-12-1${i}T08:00:00Z` }));
    const line = openedLine([...many, { name: 'Say "hi"', lastOpen: "2026-12-25T23:00:00Z" }])!;
    expect(DRAFT_OPENED_MAX).toBe(5);
    expect(line).toContain('"Say \\"hi\\"" (last opened 2026-12-25), "Deck 6" (last opened 2026-12-16)');
    // Opens are per link, not per person (cross-exam round 53): the line never says the person written to opened it.
    expect(line).not.toMatch(/The customer opened|they opened/);
    expect(line).toMatch(/^Someone on the customer's side opened this collateral, sent on this deal/);
    expect(line).not.toContain("Deck 2");
    expect(line).toMatch(/it was not said on the call/);
  });
});
