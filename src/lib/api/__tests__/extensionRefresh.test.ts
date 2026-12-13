import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const profile = vi.fn();
const signOut = vi.fn(async () => ({ data: null, error: null }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.maybeSingle = async () => profile();
      return q;
    },
    auth: { admin: { signOut } },
  }),
}));

import { refreshExtensionSession } from "@/lib/api/extensionRefresh";

/**
 * The shared Supabase-refresh handler both extension refresh routes call (one mechanism, not a fork). Its
 * branches: env not configured → 500; upstream renews → ok with tokens; upstream rejects / no access_token →
 * 401; upstream throws → 502; and the refresh-token fallback when Supabase omits a rotated one.
 */

const okFetch = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

beforeEach(() => {
  profile.mockReset();
  profile.mockResolvedValue({ data: { status: "active" }, error: null });
  signOut.mockClear();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://sb.example.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("refreshExtensionSession", () => {
  it("env not configured → 500", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const r = await refreshExtensionSession("old-refresh");
    expect(r).toEqual({ ok: false, status: 500, error: "Auth not configured." });
  });

  it("upstream renews → ok with the new tokens", async () => {
    vi.stubGlobal("fetch", okFetch({ access_token: "new-access", refresh_token: "new-refresh", user: { id: "u1" } }));
    const r = await refreshExtensionSession("old-refresh");
    expect(r).toEqual({ ok: true, accessToken: "new-access", refreshToken: "new-refresh" });
  });

  it("keeps the submitted refresh token when upstream omits a rotated one", async () => {
    vi.stubGlobal("fetch", okFetch({ access_token: "new-access", user: { id: "u1" } }));
    const r = await refreshExtensionSession("old-refresh");
    expect(r).toMatchObject({ ok: true, accessToken: "new-access", refreshToken: "old-refresh" });
  });

  it("upstream rejects (no access_token) → 401", async () => {
    vi.stubGlobal("fetch", okFetch({ error: "invalid_grant" }, false));
    const r = await refreshExtensionSession("old-refresh");
    expect(r).toMatchObject({ ok: false, status: 401 });
  });

  it("upstream unreachable (throws) → 502", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));
    const r = await refreshExtensionSession("old-refresh");
    expect(r).toMatchObject({ ok: false, status: 502 });
  });

  it("a removed member gets no new session and is signed out everywhere (2026-12-14)", async () => {
    vi.stubGlobal("fetch", okFetch({ access_token: "new-access", refresh_token: "new-refresh", user: { id: "u1" } }));
    profile.mockResolvedValue({ data: { status: "removed" }, error: null });
    const r = await refreshExtensionSession("old-refresh");
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(signOut).toHaveBeenCalledWith("new-access", "global");
  });

  it("an unreadable profile hands out no session", async () => {
    vi.stubGlobal("fetch", okFetch({ access_token: "new-access", user: { id: "u1" } }));
    profile.mockResolvedValue({ data: null, error: { message: "down" } });
    const r = await refreshExtensionSession("old-refresh");
    expect(r).toMatchObject({ ok: false, status: 503 });
    expect(signOut).not.toHaveBeenCalled();
  });
});

