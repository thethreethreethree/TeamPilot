import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-14: supabase-js reports a failed insert in its result (it does not throw), so the old try/catch
 * never fired and the route answered ok:true for a decision that was never stored.
 */
const insert = vi.fn();
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/validate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/validate")>()),
  readBody: async () => ({ situation: "s", userDiagnosis: "d", userProposal: "p" }),
}));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "co1" }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: async () => ({ id: "s1" }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ insert: (v: unknown) => insert(v) }),
  }),
}));

import { POST } from "../route";
const call = () => POST({} as never, { params: Promise.resolve({ id: "s1" }) });

beforeEach(() => vi.clearAllMocks());

describe("POST /sales-session/[id]/decision", () => {
  it("a failed insert is a 500, not ok:true", async () => {
    insert.mockResolvedValue({ error: { message: "rls" } });
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).ok).toBe(false);
  });
  it("a stored decision is ok:true", async () => {
    insert.mockResolvedValue({ error: null });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });
});
