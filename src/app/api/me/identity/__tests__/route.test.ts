import { describe, it, expect, vi } from "vitest";

/** GET /api/me/identity — a failed profile read is a 500, never a signed-in person with no role (review 2026-12-14). */
const st = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (st.fail ? { data: null, error: { message: "down" } } : { data: { role: "manager", full_name: "Rae Lee" }, error: null }) }) }) }),
  })),
}));

import { GET } from "../route";

describe("GET /api/me/identity", () => {
  it("returns the role and name", async () => {
    st.fail = false;
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: "u1", role: "manager", fullName: "Rae Lee" });
  });
  it("a failed read is a 500, not a person with no role", async () => {
    st.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET();
    expect(res.status).toBe(500);
  });
});
