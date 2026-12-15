import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-15: a push endpoint belongs to the browser. One still filed under a previous user of this browser is
 * moved to the person turning notifications on, instead of RLS refusing their save while the previous person's
 * notifications keep arriving.
 */
const st = vi.hoisted(() => ({ calls: [] as string[], moveFilter: [] as Array<[string, string]>, moveErr: null as null | { message: string }, upsert: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "co1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    from: () => ({ upsert: (...a: unknown[]) => { st.calls.push("upsert"); return st.upsert(...a); } }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      delete: () => ({
        eq: (c: string, v: string) => {
          st.moveFilter.push([`eq:${c}`, v]);
          return {
            neq: async (c2: string, v2: string) => {
              st.moveFilter.push([`neq:${c2}`, v2]);
              st.calls.push("move");
              return { error: st.moveErr };
            },
          };
        },
      }),
    }),
  }),
}));
import { POST } from "../route";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123";
const req = () => new Request("https://elostate.com/api/notifications/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: ENDPOINT, keys: { p256dh: "k", auth: "a" } }) }) as never;

beforeEach(() => {
  st.calls = [];
  st.moveFilter = [];
  st.moveErr = null;
  st.upsert.mockReset().mockResolvedValue({ error: null });
});

describe("POST /api/notifications/subscribe on a shared browser", () => {
  it("frees this endpoint from anyone else first, then saves it as the caller's", async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(st.calls).toEqual(["move", "upsert"]);
    expect(st.moveFilter).toEqual([["eq:endpoint", ENDPOINT], ["neq:user_id", "me"]]);
    expect(st.upsert.mock.calls[0]![0]).toMatchObject({ user_id: "me", endpoint: ENDPOINT });
  });
  it("a failed move is an error, never a half-saved subscription", async () => {
    st.moveErr = { message: "boom" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req());
    expect(res.status).toBe(500);
    expect(st.upsert).not.toHaveBeenCalled();
  });
});
