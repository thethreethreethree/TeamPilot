import { describe, it, expect } from "vitest";
import { MATCH_RULE, PERSONA_SYSTEM, parsePersonaResearch, peopleIn, personaClaimKey, personaMessage, prefilterWords, sameTitle, titleWords } from "../personaResearch";

/** Research before you reach out (C-ACCT-12): the match rule both ways, cited and counted points, no outside sources. */
describe("the title match rule", () => {
  it("matches the same words whatever the case, order, punctuation and small words, with the stated aliases", () => {
    expect(sameTitle("VP Operations", "vp, operations")).toBe(true);
    expect(sameTitle("VP of Operations", "Operations VP")).toBe(true);
    expect(sameTitle("Vice President, Operations", "VP Operations")).toBe(true);
    expect(sameTitle("Sr. Manager - Sales & Ops", "Senior Manager, Sales and Ops")).toBe(true);
    expect(sameTitle("Dir. of Finance", "Director Finance")).toBe(true);
    expect(titleWords("Head of the Operations Team")).toEqual(["head", "operations", "team"]);
  });
  it("matches nothing looser: a word more, a word less, a different word or no title at all", () => {
    expect(sameTitle("VP Sales", "VP Sales Operations")).toBe(false); // one word more
    expect(sameTitle("VP Sales Operations", "VP Sales")).toBe(false); // one word less
    expect(sameTitle("Head of Operations", "VP Operations")).toBe(false); // one word different
    expect(sameTitle("CFO", "Chief Financial Officer")).toBe(false); // no alias beyond the stated ones
    expect(sameTitle("", "")).toBe(false);
    expect(sameTitle(null, "VP")).toBe(false);
    expect(sameTitle("of the", "the of")).toBe(false); // only small words is no title
  });
  it("the rule is stated in words", () => {
    expect(MATCH_RULE).toMatch(/Same job title words/);
    expect(MATCH_RULE).toMatch(/"Vice President" reads as "VP"/);
  });
  it("pre-filters only on typed words no alias produces (so the database never drops a match)", () => {
    expect(prefilterWords("Vice President of Operations")).toEqual(["operations"]);
    expect(prefilterWords("Sr Director, Revenue Operations")).toEqual(["operations", "revenue"]);
    expect(prefilterWords("VP")).toEqual([]);
  });
});

describe("parsePersonaResearch", () => {
  const calls = [
    { sessionId: "s1", startedAt: "2026-12-01T00:00:00Z", lines: [{ seq: 1, speaker: "customer", text: "Uptime is our goal.", atMs: 1000 }] },
    { sessionId: "s2", startedAt: "2026-11-01T00:00:00Z", lines: [{ seq: 3, speaker: "customer", text: "Reporting takes days.", atMs: 3000 }] },
    { sessionId: "s3", startedAt: "2026-10-01T00:00:00Z", lines: [{ seq: 2, speaker: "customer", text: "Uptime matters.", atMs: 500 }] },
  ];
  const peopleByCall = { s1: ["k1", "k2"], s2: ["k2"], s3: ["k3"] };
  it("keeps only cited points and counts each one's calls and people from the record", () => {
    const b = parsePersonaResearch(
      JSON.stringify({
        priorities: [{ text: "People in this role asked about uptime.", cites: [{ call: "C1", seq: 1 }, { call: 3, seq: 2 }] }, { text: "Uncited.", cites: [] }],
        pains: [{ text: "Reporting is slow.", cites: [{ call: 2, seq: 3 }, { call: 2, seq: 99 }] }],
      }),
      calls,
      peopleByCall,
    )!;
    expect(b.priorities).toEqual([{ text: "People in this role asked about uptime.", cites: [{ sessionId: "s1", seq: 1, atMs: 1000 }, { sessionId: "s3", seq: 2, atMs: 500 }], calls: 2, people: 3 }]);
    expect(b.pains).toEqual([{ text: "Reporting is slow.", cites: [{ sessionId: "s2", seq: 3, atMs: 3000 }], calls: 1, people: 1 }]);
    expect(b.read).toEqual({ calls: 3, people: 3 });
  });
  it("nothing cited, or not JSON, is null (nothing to show, nothing stored)", () => {
    expect(parsePersonaResearch(JSON.stringify({ priorities: [{ text: "x", cites: [] }], pains: [] }), calls, peopleByCall)).toBeNull();
    expect(parsePersonaResearch("nope", calls, peopleByCall)).toBeNull();
  });
  it("counts people across the calls read once each", () => {
    expect(peopleIn(calls, peopleByCall)).toBe(3);
    expect(peopleIn([{ sessionId: "s2" }], peopleByCall)).toBe(1);
  });
});

describe("what the model is given", () => {
  it("the title and the calls, never the person; the prompt forbids outside knowledge and predictions", () => {
    expect(personaMessage(" VP Ops ", "=== C1 ===")).toBe("Job title these customers hold: VP Ops\n\nCalls:\n=== C1 ===");
    expect(PERSONA_SYSTEM).toMatch(/You never see the person they will contact, and you say nothing about them/);
    expect(PERSONA_SYSTEM).toMatch(/No outside knowledge of companies, people, industries or the web/);
    expect(PERSONA_SYSTEM).toMatch(/never as a prediction about anyone/);
  });
  it("the claim key is the asker's and contact's ids and a one-way hash of the calls read", () => {
    const k = personaClaimKey("u1", "c1", [{ sessionId: "s2", version: 1 }, { sessionId: "s1", version: 3 }]);
    expect(k).toMatch(/^persona:u1:c1:[0-9a-f]{32}$/);
    expect(personaClaimKey("u1", "c1", [{ sessionId: "s1", version: 3 }, { sessionId: "s2", version: 1 }])).toBe(k);
    expect(personaClaimKey("u1", "c1", [{ sessionId: "s1", version: 4 }, { sessionId: "s2", version: 1 }])).not.toBe(k);
  });
});
