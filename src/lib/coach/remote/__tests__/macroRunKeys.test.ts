import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { callBriefRunKey, followupRunKey, objectionReadRunKey, objectionsRecentRunKey, trimRunKey } from "../macroRunKeys";

/**
 * The Macro Mode run-claim keys (sweep 2026-12-26). once_claims.key is limited to 200 characters (0567); a longer key fails
 * that check, the claim throws, and every press answers 503 while stand-in claim stores keep every route test green. So
 * the longest key each can build is measured against the limit read from the migration itself.
 */
const LIMIT = (() => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/0567_once_claims.sql"), "utf8");
  const m = /length\(key\) between 1 and (\d+)/.exec(sql);
  if (!m) throw new Error("once_claims key limit not found in 0567");
  return Number(m[1]);
})();
const U = "ffffffff-ffff-ffff-ffff-ffffffffffff";

describe("Macro Mode run-claim keys stay within once_claims' key limit", () => {
  it("reads the limit from 0567 (200)", () => {
    expect(LIMIT).toBe(200);
  });
  it("the longest key of each fits", () => {
    // A trim's ends are integers (validateTrim); the largest safe integers are the longest they can print.
    const longest = [
      callBriefRunKey(U),
      followupRunKey(U, "email"),
      followupRunKey(U, "text"),
      trimRunKey(U, -Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER),
      objectionsRecentRunKey(U),
      objectionReadRunKey(U, Number.MAX_SAFE_INTEGER),
    ];
    for (const k of longest) expect(k.length).toBeLessThanOrEqual(LIMIT);
    expect(Math.max(...longest.map((k) => k.length))).toBe(77);
  });
  it("hold ids and numbers only", () => {
    expect(callBriefRunKey(U)).toBe(`call_brief:${U}`);
    expect(followupRunKey(U, "text")).toBe(`followup:${U}:text`);
    expect(trimRunKey(U, 1000, 5000)).toBe(`trim:${U}:1000:5000`);
    expect(objectionsRecentRunKey(U)).toBe(`objections_recent:${U}`);
    expect(objectionReadRunKey(U, 3)).toBe(`objection_read:${U}:3`);
  });
});
