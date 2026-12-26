import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { briefPreviewRunKey, coachingMaterialRunKey, fromPitchRunKey, salesPrepRunKey, summaryScoresRunKey, topicSuggestRunKey } from "../paidRunKeys";

/**
 * The run-claim keys of six paid runs that save nothing (sweep 2026-12-26). once_claims.key is limited to 200 characters
 * (0567): a longer key fails that check, claimOnce throws, and withAiRunClaim answers 503 to every press while a stand-in
 * claims store kept every route test green. So the longest key each can build is measured against the limit read from
 * the migration itself, and each holds ids and a hash only.
 */
const LIMIT = (() => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/0567_once_claims.sql"), "utf8");
  const m = /length\(key\) between 1 and (\d+)/.exec(sql);
  if (!m) throw new Error("once_claims key limit not found in 0567");
  return Number(m[1]);
})();
const U = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const ids = (n: number) => Array.from({ length: n }, (_, i) => `${String(i).padStart(8, "0")}-ffff-ffff-ffff-ffffffffffff`);
const SECTIONS = Array.from({ length: 12 }, () => ({ question: "q".repeat(300), instructions: "i".repeat(1000) }));

describe("paid-run keys stay within once_claims' key limit", () => {
  it("reads the limit from 0567 (200)", () => {
    expect(LIMIT).toBe(200);
  });

  it("every key's longest form fits", () => {
    const longest = [
      briefPreviewRunKey(U, U, SECTIONS),
      topicSuggestRunKey(U, "remote_sales"),
      topicSuggestRunKey(U, "sales_coach"),
      salesPrepRunKey(U, U),
      summaryScoresRunKey(U, ids(5000)),
      coachingMaterialRunKey(U, "f".repeat(600)),
      fromPitchRunKey(U, U),
    ];
    for (const key of longest) expect(key.length).toBeLessThanOrEqual(LIMIT);
    expect(Math.max(...longest.map((k) => k.length))).toBe(152);
  });

  it("holds ids and a hash only, never the words typed", () => {
    expect(briefPreviewRunKey(U, U, [{ question: "Did they mention the budget?", instructions: "" }])).toMatch(/^brief-preview:[0-9a-f-]{36}:[0-9a-f-]{36}:[0-9a-f]{64}$/);
    expect(coachingMaterialRunKey(U, "Handling the budget objection")).toMatch(/^coaching-material:[0-9a-f-]{36}:[0-9a-f]{64}$/);
    expect(summaryScoresRunKey(U, ["a", "b"])).toMatch(/^summary-scores:[0-9a-f-]{36}:[0-9a-f]{64}$/);
    expect(salesPrepRunKey(U, U)).toBe(`prep:${U}:${U}`);
    expect(fromPitchRunKey(U, U)).toBe(`from-pitch:${U}:${U}`);
    expect(topicSuggestRunKey(U, "sales_coach")).toBe(`topic-suggest:${U}:sales_coach`);
  });

  it("another input is another key; the same skill with spaces around it is the same key", () => {
    const [a, b] = ids(2) as [string, string];
    expect(briefPreviewRunKey(U, a, SECTIONS)).not.toBe(briefPreviewRunKey(U, b, SECTIONS));
    expect(briefPreviewRunKey(U, a, SECTIONS)).not.toBe(briefPreviewRunKey(U, a, SECTIONS.slice(1)));
    expect(summaryScoresRunKey(U, [a])).not.toBe(summaryScoresRunKey(U, [a, b]));
    expect(coachingMaterialRunKey(U, " Close ")).toBe(coachingMaterialRunKey(U, "Close"));
    expect(coachingMaterialRunKey(U, "Close")).not.toBe(coachingMaterialRunKey(a, "Close"));
  });
});
