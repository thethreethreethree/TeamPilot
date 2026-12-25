import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { personaClaimKey } from "../personaResearch";
import { contactBriefClaimKey } from "../contactBrief";

/**
 * The contact page's two run claim keys at their longest (review round 46): they were tested only with short ids, so
 * the 200-character rule (a longer key fails the claim insert and every press answers 503) held by arithmetic alone.
 */
const LIMIT = Number(readFileSync("supabase/migrations/0567_once_claims.sql", "utf8").match(/length\(key\) between 1 and (\d+)/)?.[1]);
const U = "8da82598-4163-4afa-82a2-72427730e0fd";
const C = "80439c32-d124-4a16-89f6-b927b27cf2ef";

describe("contact run claim keys fit once_claims", () => {
  it("reads the limit from the migration", () => {
    expect(LIMIT).toBe(200);
  });

  it("the research key, with real ids and hundreds of calls, fits and holds ids and a hash only", () => {
    const calls = Array.from({ length: 500 }, (_, i) => ({ sessionId: `${String(i).padStart(8, "0")}-d124-4a16-89f6-b927b27cf2ef`, version: 99 }));
    const k = personaClaimKey(U, C, calls);
    expect(k.length).toBeLessThanOrEqual(LIMIT);
    expect(k).toMatch(new RegExp(`^persona:${U}:${C}:[0-9a-f]{32}$`));
  });

  it("the brief key, with real ids, fits and holds ids only", () => {
    const k = contactBriefClaimKey(U, C);
    expect(k.length).toBeLessThanOrEqual(LIMIT);
    expect(k).toBe(`contact-brief:${U}:${C}`);
  });
});
