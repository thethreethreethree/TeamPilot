import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Resetting a member's sign-in codes (2026-11-23). It strips a second factor, so every refusal is pinned: admins only,
 * own company only, never yourself, never another admin; and a reset that works removes every factor, clears the flag
 * and is audited.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const ctx = { current: null as null | { userId: string; companyId: string; isAdmin: boolean } };
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ctx.current) }));
const audit = vi.fn(async () => undefined);
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: (...a: unknown[]) => audit(...(a as [])) }));
const flag = vi.fn(async () => true);
vi.mock("@/lib/auth/mfaFlag", () => ({ setMfaFlag: (...a: unknown[]) => flag(...(a as [])) }));

const member = { current: null as null | { id: string; role: string } };
const deleted: string[] = [];
const profileFilters: Array<[string, unknown]> = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => { profileFilters.push([k, v]); return q; },
        maybeSingle: async () => ({ data: member.current, error: null }),
      };
      return q;
    },
    auth: { admin: { mfa: {
      listFactors: async () => ({ data: { factors: [{ id: "f1" }, { id: "f2" }] }, error: null }),
      deleteFactor: async ({ id }: { id: string }) => { deleted.push(id); return { error: null }; },
    } } },
  }),
}));

import { POST } from "../route";

const TARGET = "11111111-1111-4111-8111-111111111111";
const req = (body: unknown) => new NextRequest("http://x/api/team/mfa-reset", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  ctx.current = { userId: "22222222-2222-4222-8222-222222222222", companyId: "c1", isAdmin: true };
  member.current = { id: TARGET, role: "Member" };
  deleted.length = 0;
  profileFilters.length = 0;
  audit.mockClear();
  flag.mockClear();
});

describe("POST /api/team/mfa-reset", () => {
  it("refuses a signed-out caller", async () => {
    ctx.current = null;
    expect((await POST(req({ userId: TARGET }))).status).toBe(401);
  });
  it("refuses a member who is not an admin", async () => {
    ctx.current = { ...ctx.current!, isAdmin: false };
    expect((await POST(req({ userId: TARGET }))).status).toBe(403);
    expect(deleted).toEqual([]);
  });
  it("refuses a malformed member id", async () => {
    expect((await POST(req({ userId: "nope" }))).status).toBe(400);
  });
  it("refuses an admin resetting their own codes", async () => {
    expect((await POST(req({ userId: ctx.current!.userId }))).status).toBe(400);
  });
  it("looks the member up in the admin's own company and refuses someone outside it", async () => {
    member.current = null;
    expect((await POST(req({ userId: TARGET }))).status).toBe(404);
    expect(profileFilters).toContainEqual(["company_id", "c1"]);
    expect(deleted).toEqual([]);
  });
  it.each(["admin", "CEO"])("refuses resetting another admin (%s)", async (role) => {
    member.current = { id: TARGET, role };
    expect((await POST(req({ userId: TARGET }))).status).toBe(403);
    expect(deleted).toEqual([]);
  });
  it("a reset removes every factor, clears the flag and is audited", async () => {
    const res = await POST(req({ userId: TARGET }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, removed: 2 });
    expect(deleted).toEqual(["f1", "f2"]);
    expect(flag).toHaveBeenCalledWith(expect.anything(), TARGET, false);
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "mfa.reset", objectId: TARGET, companyId: "c1" }));
  });
});
