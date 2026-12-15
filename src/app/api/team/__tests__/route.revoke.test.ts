import { describe, it, expect, vi, beforeEach } from "vitest";

/** DELETE /api/team?invitationId= — an admin cancels any invitation; anyone else only their own (review 2026-12-14). */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({
  getCurrentCompanyId: vi.fn(async () => "co1"),
  isAdminRole: (r: string) => ["CEO", "COO", "CFO", "admin"].includes(r),
}));
vi.mock("@/lib/supabase/admin", () => ({ findAuthUserByEmail: vi.fn(async () => null), createAdminClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { DELETE } from "../route";

function fakeSb(myRole: string | null, rows: Array<{ id: string }>) {
  const filters: Array<[string, unknown]> = [];
  const upd: Record<string, unknown> = {};
  Object.assign(upd, {
    eq: (col: string, v: unknown) => (filters.push([col, v]), upd),
    is: (col: string, v: unknown) => (filters.push([col, v]), upd),
    select: async () => ({ data: rows, error: null }),
  });
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (t: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: t === "profiles" ? { role: myRole } : null, error: null }) }) }),
      update: () => upd,
    }),
    filters,
  };
}
const req = () => new Request("http://x/api/team?invitationId=72dfec84-88b9-4514-886e-f127963ad890", { method: "DELETE" }) as never;

beforeEach(() => vi.mocked(createClient).mockReset());

describe("DELETE /api/team — revoking an invitation", () => {
  it("an admin's revoke is pinned to the company, not to who sent it", async () => {
    const sb = fakeSb("CEO", [{ id: "72dfec84-88b9-4514-886e-f127963ad890" }]);
    vi.mocked(createClient).mockResolvedValue(sb as never);
    expect((await DELETE(req())).status).toBe(200);
    expect(sb.filters).toContainEqual(["company_id", "co1"]);
    expect(sb.filters.some(([c]) => c === "invited_by")).toBe(false);
  });
  it("a malformed invitation id is a 404 and asks the database nothing (not a 500 from invalid uuid syntax)", async () => {
    const sb = fakeSb("CEO", [{ id: "abc" }]);
    vi.mocked(createClient).mockResolvedValue(sb as never);
    const bad = new Request("http://x/api/team?invitationId=abc", { method: "DELETE" }) as never;
    expect((await DELETE(bad)).status).toBe(404);
    expect(sb.filters).toEqual([]);
  });

  it("a Member can only revoke an invitation they sent; another's matches nothing → 404", async () => {
    const sb = fakeSb("Member", []);
    vi.mocked(createClient).mockResolvedValue(sb as never);
    expect((await DELETE(req())).status).toBe(404);
    expect(sb.filters).toContainEqual(["invited_by", "u1"]);
  });
});
