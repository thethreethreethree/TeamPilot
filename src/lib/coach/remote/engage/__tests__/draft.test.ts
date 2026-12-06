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
