import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Audit 2026-12-15: the customer index searched only the 500 customers it was sent and never said the list stopped
 * there. The route now searches every customer by name or email and says when its answer is capped.
 */
const calls: { or: string[]; limit: number[] } = { or: [], limit: [] };
let rows: unknown[] = [];
function chain() {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) c[m] = () => c;
  c.or = (f: string) => { calls.or.push(f); return c; };
  c.limit = (n: number) => { calls.limit.push(n); return Promise.resolve({ data: rows, error: null }); };
  return c;
}
vi.mock("@/lib/api/careAgentAuth", () => ({
  requireCareAgent: async () => ({ ok: true, companyId: "co1", sb: { from: () => chain() } }),
}));
import { GET } from "../route";

const row = (i: number) => ({ id: `c${i}`, name: `N${i}`, email: null, phone: null, lifetime_value: null, signup_date: null, last_seen_at: null, support_conversations: [{ count: 1 }] });

beforeEach(() => {
  calls.or = [];
  calls.limit = [];
});

describe("GET /api/care/agent/customers", () => {
  it("searches names and emails on the server, with the filter metacharacters stripped", async () => {
    rows = [row(1)];
    const res = await GET(new Request("http://x/api/care/agent/customers?q=ann%2C(id.gt.0)"));
    expect(res.status).toBe(200);
    expect(calls.or).toHaveLength(1);
    expect(calls.or[0]).toMatch(/^name\.ilike\.%ann +id\.gt\.0%,email\.ilike\.%ann +id\.gt\.0%$/);
    expect((await res.json()).capped).toBe(false);
  });
  it("reads without a filter when there is no search", async () => {
    rows = [];
    await GET(new Request("http://x/api/care/agent/customers"));
    expect(calls.or).toHaveLength(0);
  });
  it("says when the answer stopped at the limit", async () => {
    rows = Array.from({ length: 500 }, (_, i) => row(i));
    const body = await (await GET(new Request("http://x/api/care/agent/customers"))).json();
    expect(calls.limit).toEqual([500]);
    expect(body.capped).toBe(true);
    expect(body.limit).toBe(500);
  });
});
