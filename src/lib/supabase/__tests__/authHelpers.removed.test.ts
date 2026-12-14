import { describe, it, expect, vi, beforeEach } from "vitest";

// A removed member has no company (2026-12-10). The Bearer path (resolveApiAuth) already refused one; the cookie
// helpers did not, so every route reading its company from them kept serving a removed person.
const state = vi.hoisted(() => ({ profile: null as Record<string, unknown> | null, fail: false }));
vi.mock("server-only", () => ({}));
vi.mock("../server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.maybeSingle = async () => (state.fail ? { data: null, error: { message: "down" } } : { data: state.profile, error: null });
      return b;
    },
  }),
}));

import { getCurrentAuthContext, getCurrentCompanyId, AuthReadError } from "../auth-helpers";

beforeEach(() => { state.profile = null; state.fail = false; });

describe("auth helpers — a removed member is not in the company", () => {
  it("active member: company and context resolve", async () => {
    state.profile = { company_id: "co1", role: "CEO", status: "active" };
    expect(await getCurrentCompanyId()).toBe("co1");
    expect(await getCurrentAuthContext()).toMatchObject({ companyId: "co1", isAdmin: true });
  });

  it("removed member: no company, no context — even as a former admin", async () => {
    state.profile = { company_id: "co1", role: "CEO", status: "removed" };
    expect(await getCurrentCompanyId()).toBeNull();
    expect(await getCurrentAuthContext()).toBeNull();
  });
});

describe("auth helpers — a failed profile read is not signed out (review 2026-12-14)", () => {
  it("both helpers throw AuthReadError instead of returning null", async () => {
    state.fail = true;
    await expect(getCurrentCompanyId()).rejects.toBeInstanceOf(AuthReadError);
    await expect(getCurrentAuthContext()).rejects.toBeInstanceOf(AuthReadError);
  });
  it("no profile row (read fine) is still null", async () => {
    expect(await getCurrentCompanyId()).toBeNull();
    expect(await getCurrentAuthContext()).toBeNull();
  });
});
