import { describe, it, expect } from "vitest";
import {
  asReport,
  contactsText,
  numberRecord,
  parseResearchReport,
  reportPoints,
  researchBasis,
  researchClaimKey,
  researchMessage,
  RESEARCH_CALLS,
  RESEARCH_CONTACTS,
  RESEARCH_SECTIONS,
  RESEARCH_SYSTEM,
} from "../researchReport";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The research report's pure rules (C-AI-31 / C-AI-11): every point cites a call line that exists or a record line
 * that was given, "what the buyer said" rests on a call line only, a report with nothing under it is not usable, and
 * the basis changes whenever the calls, a transcript version or the record changes.
 */
const calls = [
  { sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", lines: [{ seq: 4, speaker: "customer", text: "We need it by March.", atMs: 61_000 }, { seq: 5, speaker: "agent", text: "Understood.", atMs: 64_000 }] },
  { sessionId: "s2", startedAt: "2026-11-20T10:00:00Z", lines: [{ seq: 1, speaker: "customer", text: "Budget is tight.", atMs: null }] },
];
const RECORD = `Now: stage Proposal (open); amount 12,000; close date 2027-03-01; next call not booked.

Changes (newest first):
- 2026-12-02: close date changed from 2027-01-15 to 2027-03-01

To-dos:
- none

Contacts:
- Pat Lee, CFO (decision maker on the deal)`;

describe("numberRecord", () => {
  it("numbers fact lines only; headings and 'none' lines stay unnumbered", () => {
    const { block, lines } = numberRecord(RECORD);
    expect(lines).toEqual([
      "Now: stage Proposal (open); amount 12,000; close date 2027-03-01; next call not booked.",
      "2026-12-02: close date changed from 2027-01-15 to 2027-03-01",
      "Pat Lee, CFO (decision maker on the deal)",
    ]);
    expect(block).toContain("[R1] Now:");
    expect(block).toContain("[R3] - Pat Lee");
    expect(block).toContain("Changes (newest first):");
    expect(block).not.toMatch(/\[R\d+\] - none/);
  });
});

describe("contactsText", () => {
  it("lists contacts with title and role, says when the list is cut, and says none", () => {
    expect(contactsText([{ name: "Pat Lee", title: "CFO", role: "decision_maker" }, { name: "Sam", title: null, role: "other" }], 5)).toBe(
      "Contacts (the first 2 by name; more are linked):\n- Pat Lee, CFO (decision maker on the deal)\n- Sam",
    );
    expect(contactsText([], 0)).toBe("Contacts:\n- none linked");
  });
});

describe("reportPoints", () => {
  const record = numberRecord(RECORD).lines;
  it("keeps a real call line and a real record line, and drops cites that name neither", () => {
    const pts = reportPoints(
      [{ text: "Close date slipped to March.", cites: [{ call: "C1", seq: 4 }, { record: "R2" }, { call: "C1", seq: 99 }, { call: "C9", seq: 1 }, { record: "R9" }, { record: 0 }] }],
      calls, record, 5,
    );
    expect(pts).toEqual([{ text: "Close date slipped to March.", cites: [{ sessionId: "s1", seq: 4, atMs: 61_000 }, { record: 2, text: record[1] }] }]);
  });
  it("drops a point left with no cite, and stops at the maximum", () => {
    const raw = [{ text: "Unsupported.", cites: [] }, { text: "A", cites: [{ call: 2, seq: 1 }] }, { text: "B", cites: [{ call: 2, seq: 1 }] }];
    expect(reportPoints(raw, calls, record, 1).map((p) => p.text)).toEqual(["A"]);
  });
  it("what the buyer said rests on a call line: a record line alone doesn't count", () => {
    expect(reportPoints([{ text: "Pat decides.", cites: [{ record: "R3" }] }], calls, record, 5, true)).toEqual([]);
    expect(reportPoints([{ text: "Needs March.", cites: [{ record: "R3" }, { call: "C1", seq: 4 }] }], calls, record, 5, true)[0]!.cites).toEqual([{ sessionId: "s1", seq: 4, atMs: 61_000 }]);
    // Without callsOnly the record line is kept.
    expect(reportPoints([{ text: "Pat decides.", cites: [{ record: "R3" }] }], calls, record, 5)).toHaveLength(1);
  });
  it("names each cite once", () => {
    const pts = reportPoints([{ text: "x", cites: [{ call: "C1", seq: 4 }, { call: "c1", seq: 4 }, { record: "R1" }, { record: "r1" }] }], calls, record, 5);
    expect(pts[0]!.cites).toHaveLength(2);
  });
});

describe("parseResearchReport", () => {
  const record = numberRecord(RECORD).lines;
  const good = { summary: [{ text: "Late-stage, slipping.", cites: [{ record: "R2" }] }], buyer: [{ text: "Needs it by March.", cites: [{ call: "C1", seq: 4 }] }], risks: [], questions: [], next: [{ text: "Book the next call.", cites: [{ record: "R1" }] }] };
  it("parses a good reply with what it read", () => {
    const r = parseResearchReport(JSON.stringify(good), calls, record)!;
    expect(r.buyer).toHaveLength(1);
    expect(r.next[0]!.cites).toEqual([{ record: 1, text: record[0] }]);
    expect(r.read).toEqual({ calls: 2, recordLines: 3 });
  });
  it("is not usable when it isn't JSON, or when nothing backs it (a summary alone is an unsupported claim)", () => {
    expect(parseResearchReport("not json", calls, record)).toBeNull();
    expect(parseResearchReport(JSON.stringify({ summary: good.summary, buyer: [], risks: [], questions: [], next: [] }), calls, record)).toBeNull();
    expect(parseResearchReport(JSON.stringify({ ...good, buyer: [{ text: "x", cites: [{ call: 1, seq: 404 }] }], next: [] }), calls, record)).toBeNull();
  });
});

describe("researchBasis and the claim key", () => {
  const v = [{ sessionId: "s1", version: 1 }, { sessionId: "s2", version: 3 }];
  it("changes with a call, a transcript version, or the record — and not with call order", () => {
    const b = researchBasis(v, RECORD);
    expect(researchBasis([...v].reverse(), RECORD)).toBe(b);
    expect(researchBasis([{ sessionId: "s1", version: 2 }, v[1]!], RECORD)).not.toBe(b);
    expect(researchBasis(v.slice(0, 1), RECORD)).not.toBe(b);
    expect(researchBasis(v, `${RECORD}\n- a new to-do`)).not.toBe(b);
    expect(researchBasis([], RECORD)).toMatch(/^no-calls\|record:/);
  });
  it("the claim key holds ids and a hash only, never the record's words, and fits the table", () => {
    const k = researchClaimKey("deal", "d1", researchBasis(v, RECORD));
    expect(k).toMatch(/^research:deal:d1:[0-9a-f]{32}$/);
    expect(k).not.toMatch(/Pat|March/);
    expect(k.length).toBeLessThanOrEqual(200);
    expect(researchClaimKey("account", "d1", researchBasis(v, RECORD))).not.toBe(k);
  });
});

describe("the prompt and the message", () => {
  it("asks for every section, the two cite kinds, and no invention", () => {
    for (const s of RESEARCH_SECTIONS) expect(RESEARCH_SYSTEM).toContain(`"${s.key}"`);
    expect(RESEARCH_SYSTEM).toMatch(/\{"record": "R<n>"\}/);
    expect(RESEARCH_SYSTEM).toMatch(/Never guess, assume or invent/);
  });
  it("says when there are no calls", () => {
    expect(researchMessage("", "[R1] Now: x")).toContain("(no calls with transcripts)");
  });
});

describe("asReport", () => {
  it("accepts a stored report and refuses anything else", () => {
    expect(asReport({ summary: [], buyer: [], risks: [], questions: [], next: [], read: { calls: 1, recordLines: 1 } })).not.toBeNull();
    expect(asReport({ summary: [], buyer: [] })).toBeNull();
    expect(asReport(null)).toBeNull();
  });
});

describe("drift guards", () => {
  it("the table's cardinality caps hold the gatherer's caps", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/0598_research_reports.sql"), "utf8");
    const cap = (col: string) => Number(new RegExp(`cardinality\\(${col}\\) <= (\\d+)`).exec(sql)?.[1]);
    expect(RESEARCH_CALLS).toBeLessThanOrEqual(cap("session_ids"));
    expect(RESEARCH_CONTACTS).toBeLessThanOrEqual(cap("contact_ids"));
    // The account's deals (accountDetail reads at most 200) fit prospect_ids.
    expect(cap("prospect_ids")).toBeGreaterThanOrEqual(200);
  });
});
