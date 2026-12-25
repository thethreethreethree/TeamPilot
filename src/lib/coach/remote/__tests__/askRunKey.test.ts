import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { agentRunKey, askRunKey } from "../askRunKey";

/**
 * The run-claim keys for Ask and on-demand agents (sweep 2026-12-25). once_claims.key is limited to 200 characters
 * (0567). A longer key fails that check, claimOnce throws, and withAiRunClaim answers 503 to every press: the feature
 * would stop working while a stand-in claims store kept every other test green. So the longest key each can build is
 * measured against the limit read from the migration itself.
 */
const LIMIT = (() => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/0567_once_claims.sql"), "utf8");
  const m = /length\(key\) between 1 and (\d+)/.exec(sql);
  if (!m) throw new Error("once_claims key limit not found in 0567");
  return Number(m[1]);
})();
const U = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const ids = (n: number) => Array.from({ length: n }, (_, i) => `${String(i).padStart(8, "0")}-ffff-ffff-ffff-ffffffffffff`);

describe("run-claim keys stay within once_claims' key limit", () => {
  it("reads the limit from 0567 (200)", () => {
    expect(LIMIT).toBe(200);
  });

  it("the longest Ask key fits: a 2,000-character question, 50 calls, long notes, a chat and a scope", () => {
    const key = askRunKey(U, { question: "q".repeat(2000), sessionIds: ids(50), chatId: U, deep: true, notes: "n".repeat(8000), scope: { kind: "account", id: U } });
    expect(key.length).toBeLessThanOrEqual(LIMIT);
  });

  it("the longest agent key fits: ten calls", () => {
    expect(agentRunKey(U, U, ids(10)).length).toBeLessThanOrEqual(LIMIT);
  });

  it("holds ids and a hash only, never the words asked", () => {
    const key = askRunKey(U, { question: "What did they say about the budget?", sessionIds: [U], chatId: null, deep: false });
    expect(key).not.toMatch(/budget/);
    expect(key).toMatch(/^ask:[0-9a-f-]{36}:[0-9a-f]{64}$/);
    expect(agentRunKey(U, U, [U])).toMatch(/^agent:[0-9a-f-]{36}:[0-9a-f-]{36}:[0-9a-f]{64}$/);
  });

  it("the same calls in another order or repeated are one key; another agent or another call set is another key", () => {
    const [a, b] = ids(2) as [string, string];
    expect(agentRunKey(U, U, [a, b])).toBe(agentRunKey(U, U, [b, a, a]));
    expect(agentRunKey(U, U, [a])).not.toBe(agentRunKey(U, U, [b]));
    expect(agentRunKey(U, U, [a])).not.toBe(agentRunKey(U, a, [a]));
    expect(askRunKey(U, { question: "x", sessionIds: [a, b], chatId: null, deep: false })).toBe(askRunKey(U, { question: " x ", sessionIds: [b, a], chatId: null, deep: false }));
    expect(askRunKey(U, { question: "x", sessionIds: [a], chatId: null, deep: false })).not.toBe(askRunKey(U, { question: "x", sessionIds: [a], chatId: null, deep: true }));
  });
});
