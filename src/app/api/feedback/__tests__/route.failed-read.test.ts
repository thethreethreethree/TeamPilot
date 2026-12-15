import { describe, it, expect, vi } from "vitest";

/** Review 2026-12-14: a failed profile read must not tell a signed-in person to finish onboarding. */
const st = vi.hoisted(() => ({ fail: true }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/mentions/emit", () => ({ emitMentionEvents: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => (st.fail ? { data: null, error: { message: "down" } } : { data: null, error: null });
    return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => q };
  }),
}));

import { GET } from "../route";
import { PATCH } from "../[id]/route";

const req = (url: string) => ({ nextUrl: new URL(url), url, headers: new Headers(), json: async () => ({ status: "triaged" }) }) as never;

describe("feedback routes — a failed profile read", () => {
  it("GET answers 500, not Complete onboarding first", async () => {
    st.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(req("http://x/api/feedback?mine=1"));
    expect(res.status).toBe(500);
  });
  it("PATCH answers 500, not Complete onboarding first", async () => {
    st.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await PATCH(req("http://x/api/feedback/bd19836d-db62-411c-85ab-251ccaca5645"), { params: Promise.resolve({ id: "bd19836d-db62-411c-85ab-251ccaca5645" }) });
    expect(res.status).toBe(500);
  });
  it("no company (read fine) still answers 400 onboarding", async () => {
    st.fail = false;
    const res = await GET(req("http://x/api/feedback?mine=1"));
    expect(res.status).toBe(400);
  });
});
