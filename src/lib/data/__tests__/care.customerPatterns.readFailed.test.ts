import { describe, it, expect, vi } from "vitest";

/**
 * fetchCustomerPatterns (review 2026-12-14): a failed read is not "not enough conversations yet". It used to return an
 * empty aggregate, and the agent's panel said "We need a few more conversations with this customer" about a customer
 * with a long history. It now throws; only the missing-column (0188 unapplied) retry keeps the counts.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { fetchCustomerPatterns } from "../care";

/** Each .from() answers the next queued result once its two .eq filters are applied. */
function sbWith(results: Array<{ data: unknown; error: unknown }>) {
  let i = 0;
  return {
    from: () => {
      const r = results[i++];
      let eqs = 0;
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => (++eqs === 2 ? Promise.resolve(r) : b),
      };
      return b;
    },
  };
}

describe("fetchCustomerPatterns", () => {
  it("throws on a read error instead of answering an empty history", async () => {
    vi.mocked(createClient).mockResolvedValue(sbWith([{ data: null, error: { message: "timeout", code: "57014" } }]) as never);
    await expect(fetchCustomerPatterns("c1", "cust1")).rejects.toThrow(/customer patterns/);
  });
  it("throws when the counts-only retry fails too", async () => {
    vi.mocked(createClient).mockResolvedValue(
      sbWith([
        { data: null, error: { message: 'column "handoff_topic" does not exist', code: "42703" } },
        { data: null, error: { message: "timeout", code: "57014" } },
      ]) as never,
    );
    await expect(fetchCustomerPatterns("c1", "cust1")).rejects.toThrow(/customer patterns/);
  });
  it("still counts a real history", async () => {
    const rows = Array.from({ length: 4 }, (_, k) => ({ resolved_at: k < 3 ? "2026-12-01T00:00:00Z" : null, handoff_topic: "billing" }));
    vi.mocked(createClient).mockResolvedValue(sbWith([{ data: rows, error: null }]) as never);
    const p = await fetchCustomerPatterns("c1", "cust1");
    expect(p.totalConversations).toBe(4);
    expect(p.resolvedConversations).toBe(3);
  });
});
