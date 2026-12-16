import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/onboarding-steps (0541): the database's policy and check are the gate; the route maps their answers. */
const st = vi.hoisted(() => ({ insertError: null as { code?: string; message: string } | null, rows: [] as unknown[], read: { data: null as unknown, error: null as unknown } }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => ({
      select: () => ({ maybeSingle: async () => st.read }),
      insert: async (row: unknown) => (st.rows.push(row), { error: st.insertError }),
    }),
  }),
}));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  st.insertError = null;
  st.rows = [];
  st.read = { data: null, error: null };
});

describe("onboarding steps", () => {
  it("no list yet reads as the default steps", async () => {
    expect(await (await GET(new NextRequest("http://x/api"))).json()).toEqual({ steps: ["Kickoff call", "Set up", "First value", "Live"] });
  });
  it("the company's list when it has one", async () => {
    st.read = { data: { steps: ["Kickoff", "Live"] }, error: null };
    expect(await (await GET(new NextRequest("http://x/api"))).json()).toEqual({ steps: ["Kickoff", "Live"] });
  });
  it("a failed read is a 500, never the default", async () => {
    st.read = { data: null, error: { message: "boom" } };
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(500);
  });
  it("saves the whole list, company and actor from the session", async () => {
    expect((await post({ steps: [" Kickoff ", "Live"] })).status).toBe(200);
    expect(st.rows).toEqual([{ company_id: "co1", steps: ["Kickoff", "Live"], actor_id: "u1" }]);
  });
  it("a rep is refused by the policy: 403", async () => {
    st.insertError = { code: "42501", message: "rls" };
    expect((await post({ steps: ["Kickoff"] })).status).toBe(403);
  });
  it("a step named twice is refused by the check: 400", async () => {
    st.insertError = { code: "23514", message: "check" };
    expect((await post({ steps: ["Kickoff", "kickoff"] })).status).toBe(400);
  });
  it("an empty or oversized list never reaches the database", async () => {
    expect((await post({ steps: [] })).status).toBe(400);
    expect((await post({ steps: Array.from({ length: 13 }, (_, i) => `S${i}`) })).status).toBe(400);
    expect(st.rows).toEqual([]);
  });
});
