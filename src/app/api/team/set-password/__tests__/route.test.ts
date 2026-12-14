import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/team/set-password — the forced first-login change. Pins:
 *   · the caller comes from resolveApiAuth (cookie or Bearer; a Bearer token for someone with multi-factor sign-in must
 *     have passed its code — review 2026-12-14), never the body;
 *   · it works only while must_change_password is set: any other change goes through Settings (review 2026-12-14);
 *   · it sets the caller's own password and clears the flag.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const resolveApiAuth = vi.fn();
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: (r: unknown) => resolveApiAuth(r) }));
const updateUserById = vi.fn();
const flagUpdate = vi.fn();
const flagRead = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { updateUserById: (id: string, a: unknown) => updateUserById(id, a) } },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => flagRead() }) }),
      update: (v: unknown) => ({ eq: () => flagUpdate(v) }),
    }),
  }),
}));

import { POST } from "../route";
const req = (body: unknown, headers: Record<string, string> = {}) =>
  ({ json: async () => body, headers: new Headers(headers) }) as unknown as Parameters<typeof POST>[0];
const ME = { userId: "u1", companyId: "c1", role: "Member", isAdmin: false };

beforeEach(() => {
  vi.clearAllMocks();
  flagRead.mockResolvedValue({ data: { must_change_password: true }, error: null });
  updateUserById.mockResolvedValue({ error: null });
  flagUpdate.mockResolvedValue({ error: null });
});

describe("POST /api/team/set-password", () => {
  it("401 when resolveApiAuth finds no caller (signed out, or a Bearer token that hasn't passed its code)", async () => {
    resolveApiAuth.mockResolvedValue(null);
    expect((await POST(req({ password: "Team@2026" }, { authorization: "Bearer password-only" }))).status).toBe(401);
    expect(updateUserById).not.toHaveBeenCalled();
  });
  it("rejects a weak password (400)", async () => {
    resolveApiAuth.mockResolvedValue(ME);
    expect((await POST(req({ password: "weakpass" }))).status).toBe(400);
  });
  it("sets the caller's OWN password (id from the session) and clears the flag", async () => {
    resolveApiAuth.mockResolvedValue(ME);
    const res = await POST(req({ password: "Team@2026" }));
    expect(res.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith("u1", { password: "Team@2026" });
    expect(flagUpdate).toHaveBeenCalledWith({ must_change_password: false });
  });
  it("the phone (Bearer) sets the token's user's password", async () => {
    resolveApiAuth.mockResolvedValue({ ...ME, userId: "phone-user" });
    const res = await POST(req({ password: "Team@2026" }, { authorization: "Bearer t" }));
    expect(res.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith("phone-user", { password: "Team@2026" });
  });
  it("403 when no forced change is pending: a session can't replace a password here", async () => {
    resolveApiAuth.mockResolvedValue(ME);
    flagRead.mockResolvedValue({ data: { must_change_password: false }, error: null });
    const res = await POST(req({ password: "Team@2026" }));
    expect(res.status).toBe(403);
    expect(updateUserById).not.toHaveBeenCalled();
  });
  it("500 when the flag can't be read, and nothing changes", async () => {
    resolveApiAuth.mockResolvedValue(ME);
    flagRead.mockResolvedValue({ data: null, error: { message: "down" } });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req({ password: "Team@2026" }));
    err.mockRestore();
    expect(res.status).toBe(500);
    expect(updateUserById).not.toHaveBeenCalled();
  });
});
