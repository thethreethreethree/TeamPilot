import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/finance/integrity: a caller without a finance role is told who can run the check (403), not sent to server
 * logs they cannot reach; any other failure is still a 500 that is NOT a pass (supervisor 2026-12-24).
 */
const st = vi.hoisted(() => ({ rpc: { data: null as unknown, error: null as null | { message?: string } } }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => st.rpc,
  }),
}));

import { GET } from "../route";

beforeEach(() => {
  st.rpc = { data: null, error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("ledger integrity route", () => {
  it("a role the database refuses gets a 403 that says who can run it", async () => {
    st.rpc = { data: null, error: { message: "Not authorized to run the integrity check" } };
    const res = await GET();
    expect(res.status).toBe(403);
    const j = await res.json();
    expect(j.error).toMatch(/Your role can't run it/);
    expect(j.error).not.toMatch(/server logs/);
  });

  it("any other failure is a 500 that says it is not a pass", async () => {
    st.rpc = { data: null, error: { message: "function fin_integrity_check() does not exist" } };
    const res = await GET();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/NOT a pass/);
  });

  it("checks that ran come back as they are", async () => {
    st.rpc = { data: [{ check_name: "Every entry balances", passed: true }], error: null };
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).checks).toHaveLength(1);
  });
});
