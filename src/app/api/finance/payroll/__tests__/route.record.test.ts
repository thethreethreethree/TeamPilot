import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/finance/payroll { action: "record" } — what a person reads when the insert is refused (audit 2026-12-15).
 * The re-import guard keeps its own sentence at 409; anything else goes through finDbError, so an RLS sentence that
 * names the table, or a server failure, never reaches the screen (it used to, at 403 for every error).
 */
const state = vi.hoisted(() => ({ error: null as { code: string; message: string } | null }));

vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));
vi.mock("@/lib/api/validate", () => ({
  readBody: async () => ({
    action: "record", periodStart: "2026-11-01", periodEnd: "2026-11-30", payDate: "2026-12-01",
    gross: 1000, netPay: 800, withholdings: 200,
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => {
      const q = { insert: () => q, select: () => q, maybeSingle: async () => ({ data: state.error ? null : { id: "r1" }, error: state.error }) };
      return q;
    },
  }),
}));

import { POST } from "../route";

const req = {} as Parameters<typeof POST>[0];

beforeEach(() => {
  state.error = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("recording a payroll run", () => {
  it("records it", async () => {
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "r1" });
  });

  it("a second import of the same run keeps its own sentence, 409", async () => {
    state.error = { code: "23505", message: 'duplicate key value violates unique constraint "fin_payroll_runs_ext"' };
    const res = await POST(req);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already been recorded/);
  });

  it("a row-level security refusal says no permission and never names the table", async () => {
    state.error = { code: "42501", message: 'new row violates row-level security policy for table "fin_payroll_runs"' };
    const res = await POST(req);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("You don't have permission to do that.");
  });

  it("a server failure is a 500 with a retry sentence, not a 403 with the database's words", async () => {
    state.error = { code: "57014", message: "canceling statement due to statement timeout" };
    const res = await POST(req);
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/statement|timeout/);
  });
});
