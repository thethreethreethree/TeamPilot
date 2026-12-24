import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The code check (multi-factor sign-in) must not open when the session's claims cannot be verified
 * (review 2026-12-14). mfaVerdict reads empty claims as "ok" — right for no session, wrong for a session whose
 * verification FAILED, which is what a getClaims error means. API: 401. Page: a 503 that asks for a refresh.
 */
const state = vi.hoisted(() => ({
  claims: null as unknown,
  claimsErr: null as unknown,
  user: { id: "u1" } as unknown,
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true, SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon" }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: state.claimsErr }),
      getUser: async () => ({ data: { user: state.user } }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  }),
}));

import { middleware } from "@/middleware";

const req = (path: string) => {
  const r = new NextRequest(new URL(`https://x.test${path}`));
  r.cookies.set("sb-proj-auth-token", "t");
  return r;
};

beforeEach(() => {
  state.claims = null;
  state.claimsErr = null;
  state.user = { id: "u1" };
});

describe("a claims verification failure", () => {
  it("API: refused with 401, never passed through", async () => {
    state.claimsErr = { message: "Invalid JWT signature" };
    const res = await middleware(req("/api/tasks"));
    expect(res.status).toBe(401);
    // Marked, so a page keeps "couldn't be verified" instead of saying the sign-in has ended (supervisor round 7).
    expect(await res.json()).toEqual({ error: "Your sign-in couldn't be verified. Sign in again.", unverified: true });
  });
  it("page: held with 503, never opened", async () => {
    state.claimsErr = { message: "jwks fetch failed" };
    const res = await middleware(req("/dashboard/tasks"));
    expect(res.status).toBe(503);
  });
});

describe("unchanged paths", () => {
  it("API: a verified session without MFA passes", async () => {
    state.claims = { app_metadata: {}, aal: "aal1" };
    const res = await middleware(req("/api/tasks"));
    expect(res.status).toBe(200);
  });
  it("API: a session that owes its code is refused with the MFA marker", async () => {
    state.claims = { app_metadata: { mfa: true }, aal: "aal1" };
    const res = await middleware(req("/api/tasks"));
    expect(res.status).toBe(401);
    expect((await res.json()).mfa).toBe(true);
  });
});
