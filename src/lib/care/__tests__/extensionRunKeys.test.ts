import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { careCoachRunKey, careDissectRunKey, careSpawnRunKey, careSummarizeRunKey, salesDissectRunKey } from "../extensionRunKeys";

/**
 * The extensions' run-claim keys (sweep 2026-12-26). once_claims.key is limited to 200 characters (0567): a longer key
 * fails that check, claimOnce throws, and withAiRunClaim answers 503 to every press. And the key holds ids and a hash
 * only, never a customer's words. Both are checked against the longest text each route accepts.
 */
const LIMIT = (() => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/0567_once_claims.sql"), "utf8");
  const m = /length\(key\) between 1 and (\d+)/.exec(sql);
  if (!m) throw new Error("once_claims key limit not found in 0567");
  return Number(m[1]);
})();
const U = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const LONG = "Customer: my refund never arrived. ".repeat(600).slice(0, 20_000);
const DRAFT = "I am sorry for the wait. ".repeat(400).slice(0, 8_000);
const keys = {
  coach: careCoachRunKey(U, { conversation: LONG, draft: DRAFT }),
  dissect: careDissectRunKey(U, { conversation: LONG }),
  spawn: careSpawnRunKey(U, { conversation: LONG }),
  summarize: careSummarizeRunKey(U, { conversation: LONG }),
  sales: salesDissectRunKey(U, { conversation: LONG }),
};

describe("extension run-claim keys", () => {
  it("reads the limit from 0567 (200)", () => {
    expect(LIMIT).toBe(200);
  });

  it.each(Object.entries(keys))("%s: the longest text the route accepts still makes a key within the limit", (_n, key) => {
    expect(key.length).toBeLessThanOrEqual(LIMIT);
  });

  it.each(Object.entries(keys))("%s: the kind, the presser's id and one sha256, never the words", (_n, key) => {
    expect(key).toMatch(/^(care-ext-(coach|dissect|spawn|summarize)|sales-ext-dissect):[0-9a-f-]{36}:[0-9a-f]{64}$/);
    expect(key).not.toMatch(/refund|sorry/i);
  });

  it("each tool has its own kind, so one tool's run never holds another's", () => {
    expect(new Set(Object.values(keys).map((k) => k.split(":")[0])).size).toBe(5);
  });

  it("other text is another key; the same text is the same key", () => {
    expect(careCoachRunKey(U, { conversation: "a", draft: "b" })).toBe(careCoachRunKey(U, { conversation: "a", draft: "b" }));
    expect(careCoachRunKey(U, { conversation: "a", draft: "b" })).not.toBe(careCoachRunKey(U, { conversation: "a", draft: "c" }));
    // The two fields cannot run into each other: "ab" + "" is not "a" + "b".
    expect(careCoachRunKey(U, { conversation: "ab", draft: "" })).not.toBe(careCoachRunKey(U, { conversation: "a", draft: "b" }));
    expect(salesDissectRunKey(U, { conversation: "a" })).not.toBe(salesDissectRunKey(U, { conversation: "b" }));
    expect(careDissectRunKey(U, { conversation: "a" })).not.toBe(careDissectRunKey("eeeeeeee-ffff-ffff-ffff-ffffffffffff", { conversation: "a" }));
  });
});
