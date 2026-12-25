import { describe, it, expect } from "vitest";
import { contactBriefClaimKey, contactBriefMessage, numberRecord, parseContactBrief } from "../contactBrief";

describe("contactBriefMessage", () => {
  it("names the person, with their title when there is one", () => {
    expect(contactBriefMessage({ name: "Dana", title: "CFO" }, "C1…")).toBe("The person: Dana, CFO\n\nCalls:\nC1…");
    expect(contactBriefMessage({ name: " Dana ", title: null }, "x")).toMatch(/^The person: Dana\n/);
    expect(contactBriefMessage({ name: null, title: "  " }, "x")).toMatch(/^The person: this contact\n/);
  });
  it("gives the record as its own labeled source after the calls, or says it was left out", () => {
    expect(contactBriefMessage({ name: "Dana", title: null }, "C1", "[R1] Contact: Dana")).toBe("The person: Dana\n\nCalls:\nC1\n\nCONTACT RECORD (cite a line by its R number):\n[R1] Contact: Dana");
    expect(contactBriefMessage({ name: "Dana", title: null }, "C1", null)).toBe("The person: Dana\n\nCalls:\nC1\n\nCONTACT RECORD: not included (it isn't open to the person asking).");
  });
});

describe("the contact record, numbered", () => {
  it("numbers the contact line and each fact line; headings and none lines are not facts", () => {
    const n = numberRecord("Contact: Dana; title CFO; account Acme.\n\nDeals they are on that you can see (1):\n- Roof: their role Champion\n\nChanges (newest first):\n- none recorded");
    expect(n.lines).toEqual(["Contact: Dana; title CFO; account Acme.", "Roof: their role Champion"]);
    expect(n.block).toContain("[R1] Contact: Dana");
    expect(n.block).toContain("[R2] - Roof");
    expect(n.block).not.toContain("[R3]");
  });
});

describe("parseContactBrief", () => {
  const calls = [{ sessionId: "s1", startedAt: "2026-12-01T00:00:00Z", lines: [{ seq: 4, speaker: "customer", text: "Budget is mine.", atMs: 2000 }] }];
  const record = ["Contact: Dana", "Roof: their role Champion"];
  it("keeps call cites and record cites; what they care about must rest on a call line", () => {
    const b = parseContactBrief(
      JSON.stringify({
        standing: "Champion on Roof.",
        happened: [{ text: "Owns budget.", cites: [{ call: "C1", seq: 4 }] }, { text: "From the record only.", cites: [{ record: "R2" }] }],
        risks: [{ text: "On one deal.", cites: [{ record: "R2" }] }, { text: "Made up.", cites: [{ record: "R9" }] }],
        next: [{ text: "Call her.", cites: [{ call: 1, seq: 4 }, { record: 1 }] }],
      }),
      calls,
      record,
    )!;
    expect(b.happened.map((p) => p.text)).toEqual(["Owns budget."]);
    expect(b.risks).toEqual([{ text: "On one deal.", cites: [{ record: 2, text: "Roof: their role Champion" }] }]);
    expect(b.next[0]!.cites).toEqual([{ sessionId: "s1", seq: 4, atMs: 2000 }, { record: 1, text: "Contact: Dana" }]);
    expect(b.standing).toBe("Champion on Roof.");
  });
  it("with no record given, a record cite counts for nothing; nothing cited clears the standing line; junk is null", () => {
    const b = parseContactBrief(JSON.stringify({ standing: "Says a lot.", happened: [], risks: [{ text: "R only.", cites: [{ record: "R1" }] }], next: [] }), calls)!;
    expect(b.risks).toEqual([]);
    expect(b.standing).toBe("");
    expect(parseContactBrief("not json", calls, record)).toBeNull();
    expect(parseContactBrief(JSON.stringify({ other: 1 }), calls, record)).toBeNull();
  });
  it("the claim key is ids only", () => {
    expect(contactBriefClaimKey("u1", "c1")).toBe("contact-brief:u1:c1");
  });
});
