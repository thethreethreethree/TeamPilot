import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Finance roles and approval limits (0157). The subtle rules are pinned: an omitted limit leaves the stored one alone
 * (writing null would silently grant unlimited approval), an explicit null is unlimited, 0 is a real "approve
 * nothing", and a write RLS refused is said, never reported as saved.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "c1" }));

const state = { user: { id: "u-ctl" } as null | { id: string }, rows: [{ user_id: "x" }] as unknown[], upserts: [] as Array<Record<string, unknown>> };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: () => ({
      upsert: (row: Record<string, unknown>) => {
        state.upserts.push(row);
        return { select: () => ({ maybeSingle: async () => ({ data: state.rows[0] ?? null, error: null }) }) };
      },
    }),
  }),
}));

import { POST } from "../route";

const U = "33333333-3333-4333-8333-333333333333";
const req = (body: unknown) => new NextRequest("http://x/api/finance/roles", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  state.user = { id: "u-ctl" };
  state.rows = [{ user_id: U }];
  state.upserts = [];
});

describe("POST /api/finance/roles", () => {
  it("refuses a signed-out caller", async () => {
    state.user = null;
    expect((await POST(req({ userId: U, role: "approver" }))).status).toBe(401);
  });
  it("re-granting a role without a limit leaves the stored ceiling alone", async () => {
    expect((await POST(req({ userId: U, role: "approver" }))).status).toBe(200);
    expect(state.upserts[0]).not.toHaveProperty("approval_limit");
    expect(state.upserts[0]).toMatchObject({ company_id: "c1", user_id: U, role: "approver", granted_by: "u-ctl" });
  });
  it("an explicit null is unlimited and 0 is approve nothing", async () => {
    await POST(req({ userId: U, role: "approver", approvalLimit: null }));
    await POST(req({ userId: U, role: "approver", approvalLimit: 0 }));
    expect(state.upserts[0]?.approval_limit).toBeNull();
    expect(state.upserts[1]?.approval_limit).toBe(0);
  });
  it("refuses a negative limit, an unknown role and extra fields", async () => {
    expect((await POST(req({ userId: U, role: "approver", approvalLimit: -1 }))).status).toBe(400);
    expect((await POST(req({ userId: U, role: "owner" }))).status).toBe(400);
    expect((await POST(req({ userId: U, role: "approver", company_id: "other" }))).status).toBe(400);
    expect(state.upserts).toEqual([]);
  });
  it("a write RLS refused is reported as not saved", async () => {
    state.rows = [];
    const res = await POST(req({ userId: U, role: "cfo" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/only a controller or CFO/);
  });
});
