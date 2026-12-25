import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Removing an authenticator (review 2026-12-14): the "what is left" list was read without its error, so a failed list
 * read as none left and switched the sign-in code requirement off while a verified authenticator might remain.
 */
const st = vi.hoisted(() => ({ listError: null as { message: string } | null, flagCalls: [] as boolean[] }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "u1" } } }),
      refreshSession: async () => ({}),
      mfa: {
        unenroll: async () => ({ error: null }),
        listFactors: async () => (st.listError ? { data: null, error: st.listError } : { data: { all: [], totp: [] }, error: null }),
      },
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }),
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: async () => {} }));
vi.mock("@/lib/auth/mfaFlag", () => ({ setMfaFlag: async (_a: unknown, _u: string, on: boolean) => { st.flagCalls.push(on); return true; } }));

import { DELETE, POST } from "../route";

const del = () => new Request("http://x/api/me/mfa", { method: "DELETE", body: JSON.stringify({ factorId: "f1" }) }) as never;

beforeEach(() => {
  st.listError = null;
  st.flagCalls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("DELETE /api/me/mfa — the list of what is left", () => {
  it("a failed list leaves the code requirement on", async () => {
    st.listError = { message: "timeout" };
    const res = await DELETE(del());
    expect(res.status).toBe(502);
    expect(st.flagCalls).toEqual([]);
    expect(await res.json()).toEqual({ error: "The authenticator was removed, but we couldn't confirm what is left, so signing in still asks for a code.", removed: true });
  });
  it("an empty list switches it off", async () => {
    const res = await DELETE(del());
    expect(res.status).toBe(200);
    expect(st.flagCalls).toEqual([false]);
  });
});

describe("POST /api/me/mfa — a failed list", () => {
  it("does not start setup", async () => {
    st.listError = { message: "timeout" };
    const res = await POST(new Request("http://x/api/me/mfa", { method: "POST", body: "{}" }) as never);
    expect(res.status).toBe(502);
  });
});
