import { describe, it, expect, vi } from "vitest";

/** Review 2026-12-14: a failed read must not read as no learning, no account, or onboarding not done. */
const st = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/brain", () => ({ loadBrain: vi.fn(async () => ({ v: 1 })), loadControlGate: vi.fn(async () => ({ guidanceEnabled: false })) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => (st.fail ? { data: null, error: { message: "down" } } : { data: { company_id: "co1" }, error: null });
    q.then = (r: (v: unknown) => unknown) => r(st.fail ? { data: null, error: { message: "down" } } : { data: [], error: null });
    return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => q };
  }),
}));

import { GET as brainGET } from "../route";
import { GET as learningGET } from "../learning-summary/route";

describe("brain routes — a failed read fails loud", () => {
  it("brain: a failed evolution read is a 500, not an empty learning trail", async () => {
    st.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await brainGET()).status).toBe(500);
  });
  it("brain: reads fine answers 200 with the trail", async () => {
    st.fail = false;
    const res = await brainGET();
    expect(res.status).toBe(200);
    expect((await res.json()).evolution).toEqual([]);
  });
  it("learning summary: a failed profile read is a 500, not ready false onboarding", async () => {
    st.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await learningGET()).status).toBe(500);
  });
});
