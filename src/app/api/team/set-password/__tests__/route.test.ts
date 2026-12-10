import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const bearerUser = vi.fn();
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: (r: { headers: Headers }) =>
    r.headers.get("authorization") ? { auth: { getUser: async () => ({ data: { user: bearerUser() } }) } } : null,
}));
const updateUserById = vi.fn();
const flagUpdate = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: { admin: { updateUserById: (id: string, a: unknown) => updateUserById(id, a) } },
    from: () => ({ update: (v: unknown) => ({ eq: () => flagUpdate(v) }) }),
  }),
}));

import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { POST } from "../route";
const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const req = (body: unknown, headers: Record<string, string> = {}) =>
  ({ json: async () => body, headers: new Headers(headers) }) as unknown as Parameters<typeof POST>[0];

beforeEach(() => vi.clearAllMocks());

describe("POST /api/team/set-password", () => {
  it("401 unauthenticated", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue(null);
    expect((await POST(req({ password: "Team@2026" }))).status).toBe(401);
  });
  it("rejects a weak password (400)", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "Member", isAdmin: false });
    expect((await POST(req({ password: "weakpass" }))).status).toBe(400);
  });
  it("sets the caller's OWN password (id from session) + clears the flag", async () => {
    asMock(getCurrentAuthContext).mockResolvedValue({ userId: "u1", companyId: "c1", role: "Member", isAdmin: false });
    updateUserById.mockResolvedValue({ error: null });
    flagUpdate.mockResolvedValue({ error: null });
    const res = await POST(req({ password: "Team@2026" }));
    expect(res.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith("u1", { password: "Team@2026" });
    expect(flagUpdate).toHaveBeenCalledWith({ must_change_password: false });
  });

  // 2026-12-09: the phone sends a Bearer token; a rep who only uses the app must be able to leave the team password.
  it("the phone (Bearer): sets the token's user's password and never reads the cookie", async () => {
    bearerUser.mockReturnValue({ id: "phone-user" });
    updateUserById.mockResolvedValue({ error: null });
    flagUpdate.mockResolvedValue({ error: null });
    const res = await POST(req({ password: "Team@2026" }, { authorization: "Bearer t" }));
    expect(res.status).toBe(200);
    expect(updateUserById).toHaveBeenCalledWith("phone-user", { password: "Team@2026" });
    expect(getCurrentAuthContext).not.toHaveBeenCalled();
  });
  it("the phone (Bearer) with a token that resolves to no user: 401, nothing changed", async () => {
    bearerUser.mockReturnValue(null);
    const res = await POST(req({ password: "Team@2026" }, { authorization: "Bearer stale" }));
    expect(res.status).toBe(401);
    expect(updateUserById).not.toHaveBeenCalled();
  });
});
