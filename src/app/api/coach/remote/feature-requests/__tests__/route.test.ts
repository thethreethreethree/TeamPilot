import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /feature-requests (0488): read as the caller over the window, grouped; a failed read is a 500; signed out 401. */
const st = vi.hoisted(() => ({ fail: false, auth: { userId: "u1", companyId: "co1" } as unknown, gte: [] as string[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order"]) q[m] = () => q;
      q.gte = (_c: string, v: string) => (st.gte.push(v), q);
      q.range = async (from: number) => (st.fail ? { data: null, error: { message: "boom" } } : { data: from > 0 ? [] : [
        { id: 1, session_id: "s1", seq: 2, at_ms: 3000, title: "SSO", actor_id: "u2", created_at: "2026-12-10T00:00:00Z" },
        { id: 2, session_id: "s2", seq: 5, at_ms: null, title: "sso", actor_id: "u3", created_at: "2026-12-11T00:00:00Z" },
      ], error: null });
      return q;
    },
  }),
}));
import { GET } from "../route";
const get = (q = "") => GET(new Request(`http://x/api${q}`) as never);
beforeEach(() => {
  st.fail = false;
  st.auth = { userId: "u1", companyId: "co1" };
  st.gte = [];
});

describe("feature request list", () => {
  it("groups what the caller can read, over 90 days by default", async () => {
    const j = await (await get()).json();
    expect(j).toMatchObject({ available: true, days: 90, erased: 0 });
    expect(j.groups).toHaveLength(1);
    expect(j.groups[0]).toMatchObject({ title: "SSO", calls: 2, count: 2 });
    expect(Date.now() - Date.parse(st.gte[0]!)).toBeGreaterThan(89 * 86_400_000);
    await get("?days=365");
    expect(Date.now() - Date.parse(st.gte[1]!)).toBeGreaterThan(364 * 86_400_000);
  });
  it("a failed read is a 500; signed out a 401", async () => {
    st.fail = true;
    expect((await get()).status).toBe(500);
    st.auth = null;
    expect((await get()).status).toBe(401);
  });
});
