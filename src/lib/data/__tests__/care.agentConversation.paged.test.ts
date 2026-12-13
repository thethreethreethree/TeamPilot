import { describe, it, expect, vi } from "vitest";

/**
 * The agent's thread is read in pages (review 2026-12-14). One ascending read stopped at PostgREST's 1000 rows and
 * dropped the NEWEST turns of a long thread, so the agent view, co-pilot, formulate and dissect worked from stale
 * history. listCareMessagesForCustomer was already paged; this pins the agent side to the same.
 */
const ROWS = Array.from({ length: 1500 }, (_, i) => ({
  id: `m${String(i).padStart(4, "0")}`,
  conversation_id: "c1",
  sender: i % 2 ? "agent" : "customer",
  body: `turn ${i}`,
  created_at: new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString(),
}));

function client() {
  return {
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: t === "support_conversations" ? { id: "c1", company_id: "co1", status: "open" } : null, error: null });
      // PostgREST caps a reply at 1000 rows whatever range is asked.
      q.range = async (from: number, to: number) => ({ data: ROWS.slice(from, Math.min(to + 1, from + 1000)), error: null });
      return q;
    },
  };
}
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client()) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client()) }));

import { fetchAgentConversation } from "../care";

describe("fetchAgentConversation", () => {
  it("returns every message of a 1500-message thread, the newest last", async () => {
    const r = await fetchAgentConversation("c1");
    expect(r!.messages).toHaveLength(1500);
    expect(r!.messages.at(-1)!.body).toBe("turn 1499");
  });
});
