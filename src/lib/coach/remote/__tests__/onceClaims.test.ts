import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { claimOnce, releaseOnce, releaseStaleOnce } from "../onceClaims";

/** The once-only claim (0567, widened by 0591): who wins, and which claims may be given back. */
type Call = { op: string; args: unknown[] };

function admin(answer: { error?: { code?: string; message: string } | null; data?: unknown }) {
  const calls: Call[] = [];
  const chain: Record<string, unknown> = {};
  for (const op of ["delete", "eq", "lt", "select"]) chain[op] = (...args: unknown[]) => (calls.push({ op, args }), chain);
  chain.then = (res: (v: unknown) => unknown) => res({ error: answer.error ?? null, data: answer.data });
  return {
    calls,
    client: {
      from: (table: string) => {
        calls.push({ op: "from", args: [table] });
        return { ...chain, insert: async (row: unknown) => (calls.push({ op: "insert", args: [row] }), { error: answer.error ?? null }) };
      },
    } as never,
  };
}
const C = { scope: "api_upload" as const, key: "k1:abc12345", companyId: "co1" };

describe("claimOnce", () => {
  it("won, taken on a duplicate, unavailable before the table exists, and throws on anything else", async () => {
    expect(await claimOnce(admin({}).client, C)).toBe("won");
    expect(await claimOnce(admin({ error: { code: "23505", message: "dup" } }).client, C)).toBe("taken");
    expect(await claimOnce(admin({ error: { code: "42P01", message: "missing" } }).client, C)).toBe("unavailable");
    await expect(claimOnce(admin({ error: { code: "57014", message: "timeout" } }).client, C)).rejects.toThrow(/once claim failed/);
  });
  // Sweep 2026-12-25: a scope whose migration is not applied yet (0593's hide_phrase) runs unclaimed instead of refusing.
  it("a scope the check does not allow yet is unavailable; any other check failure still throws", async () => {
    expect(await claimOnce(admin({ error: { code: "23514", message: 'new row violates check constraint "once_claims_scope_check"' } }).client, C)).toBe("unavailable");
    await expect(claimOnce(admin({ error: { code: "23514", message: 'new row violates check constraint "once_claims_key_check"' } }).client, C)).rejects.toThrow(/once claim failed/);
    // Review round 42 (O2): the constraint's name alone is not enough; another failure that merely mentions it throws.
    await expect(claimOnce(admin({ error: { code: "XX000", message: 'internal error near "once_claims_scope_check"' } }).client, C)).rejects.toThrow(/once claim failed/);
  });
});

describe("releaseStaleOnce", () => {
  it("deletes only this claim, and only if it is older than the cutoff", async () => {
    const a = admin({ data: [{ key: C.key }] });
    const before = Date.now();
    expect(await releaseStaleOnce(a.client, C, 10 * 60_000)).toBe(true);
    const eqs = a.calls.filter((c) => c.op === "eq").map((c) => c.args);
    expect(eqs).toEqual([["scope", "api_upload"], ["key", C.key], ["company_id", "co1"]]);
    const lt = a.calls.find((c) => c.op === "lt")!.args as [string, string];
    expect(lt[0]).toBe("created_at");
    const cutoff = Date.parse(lt[1]);
    expect(cutoff).toBeLessThanOrEqual(before - 10 * 60_000 + 50);
    expect(cutoff).toBeGreaterThan(before - 10 * 60_000 - 5_000);
  });
  it("nothing old enough, or a failed delete: none removed", async () => {
    expect(await releaseStaleOnce(admin({ data: [] }).client, C, 60_000)).toBe(false);
    expect(await releaseStaleOnce(admin({ error: { message: "db down" } }).client, C, 60_000)).toBe(false);
  });
});

describe("releaseOnce", () => {
  it("deletes by scope, key and company", async () => {
    const a = admin({});
    await releaseOnce(a.client, C);
    expect(a.calls.filter((c) => c.op === "eq").map((c) => c.args)).toEqual([["scope", "api_upload"], ["key", C.key], ["company_id", "co1"]]);
  });
});
