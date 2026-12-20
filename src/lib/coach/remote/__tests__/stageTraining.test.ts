import { describe, it, expect } from "vitest";
import { cleanStageLabel, selfStartDue, stageKey, stagesInUse } from "../stageTraining";

describe("stageKey (mirrors public.rss_stage_key, 0310)", () => {
  it("trims, collapses inner spaces, lower-cases", () => {
    expect(stageKey("  Demo   Booked ")).toBe("demo booked"); // PGlite replay of rss_stage_key gave the same
    expect(stageKey("NEGOTIATION")).toBe("negotiation");
    expect(stageKey(null)).toBe("");
  });
});

describe("cleanStageLabel", () => {
  it("accepts 1-60 characters once trimmed", () => {
    expect(cleanStageLabel("  Demo  booked ")).toBe("Demo booked");
    expect(cleanStageLabel("   ")).toBeNull();
    expect(cleanStageLabel("x".repeat(61))).toBeNull();
    expect(cleanStageLabel(3)).toBeNull();
  });
});

describe("selfStartDue", () => {
  it("compares the next call with the company's day when given, so a US evening keeps today's call", () => {
    const now = new Date("2026-12-15T03:00:00Z"); // Dec 14, 7pm in New York
    expect(selfStartDue("2026-12-14", now, "2026-12-14")).toBe("2026-12-14T23:59:00.000Z");
    expect(selfStartDue("2026-12-14", now)).not.toBe("2026-12-14T23:59:00.000Z"); // the UTC default reads it as past
  });

  const now = new Date("2026-11-23T15:00:00Z");
  it("is the end of the next call day when that is today or later", () => {
    expect(selfStartDue("2026-11-25", now)).toBe("2026-11-25T23:59:00.000Z");
    expect(selfStartDue("2026-11-23", now)).toBe("2026-11-23T23:59:00.000Z");
  });
  it("ends the call day in the company's timezone, so a California call is not overdue at 4pm (review 2026-12-20)", () => {
    const at = new Date("2026-12-20T18:00:00Z");
    expect(selfStartDue("2026-12-21", at, "2026-12-20", "America/Los_Angeles")).toBe("2026-12-22T07:59:00.000Z");
    expect(selfStartDue("2026-07-01", at, "2026-06-30", "America/New_York")).toBe("2026-07-02T03:59:00.000Z"); // summer time
    expect(selfStartDue("2026-12-21", at, "2026-12-20", null)).toBe("2026-12-21T23:59:00.000Z");
  });
  it("falls back to three days when there is no next call or it has passed", () => {
    expect(selfStartDue(null, now)).toBe("2026-11-26T15:00:00.000Z");
    expect(selfStartDue("2026-11-01", now)).toBe("2026-11-26T15:00:00.000Z");
  });
});

describe("stagesInUse", () => {
  it("one name per key, the most used spelling, sorted", () => {
    expect(stagesInUse(["Demo", "demo", "Demo", null, "  ", "Negotiation"])).toEqual(["Demo", "Negotiation"]);
  });
});

import { stageChoices } from "../stageTraining";
describe("stageChoices (2026-11-27)", () => {
  it("the company's stage list first, in its order, then other names in use; one spelling per stage", () => {
    expect(stageChoices(["Discovery", "Proposal"], ["proposal ", "Demo"])).toEqual(["Discovery", "Proposal", "Demo"]);
  });
  it("no company list: the names in use", () => {
    expect(stageChoices(null, ["Demo"])).toEqual(["Demo"]);
  });
});
