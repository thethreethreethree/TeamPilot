import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/accounts/:aid/onboarding (0541): the status is onboarding.ts's verdict; a step must be on the list. */
const AID = "11111111-1111-4111-8111-111111111111";
type Res = { data: unknown; error: { code?: string; message: string } | null };
const st = vi.hoisted(() => ({
  steps: { data: { steps: ["Kickoff", "Live"] }, error: null } as Res,
  marks: { data: [], error: null } as Res,
  deals: { data: [], error: null } as Res,
  insertError: null as { code?: string; message: string } | null,
  rows: [] as unknown[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => st.steps;
      q.range = async (f: number) => (f > 0 ? { data: [], error: null } : t === "remote_prospects_current" ? st.deals : st.marks);
      q.then = (ok: (v: unknown) => unknown) => ok(t === "remote_prospects_current" ? st.deals : st.marks);
      q.insert = async (row: unknown) => (st.rows.push(row), { error: st.insertError });
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const params = { params: Promise.resolve({ aid: AID }) };
const get = async () => GET(new NextRequest("http://x/api"), params);
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }), params);
const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
beforeEach(() => {
  st.steps = { data: { steps: ["Kickoff", "Live"] }, error: null };
  st.marks = { data: [], error: null };
  st.deals = { data: [], error: null };
  st.insertError = null;
  st.rows = [];
});

describe("account onboarding", () => {
  it("an account with no won deal reads none", async () => {
    st.deals = { data: [{ status: "open", close_date: null }], error: null };
    expect(await (await get()).json()).toMatchObject({ status: "none", done: 0, total: 2 });
  });
  it("a customer with a step marked recently is onboarding, the step shown done", async () => {
    st.deals = { data: [{ status: "won", close_date: recent.slice(0, 10) }], error: null };
    st.marks = { data: [{ id: 1, account_id: AID, step: "Kickoff", done: true, created_at: recent }], error: null };
    const body = await (await get()).json();
    expect(body).toMatchObject({ status: "onboarding", done: 1, total: 2 });
    expect(body.steps[0]).toMatchObject({ name: "Kickoff", done: true });
  });
  it("a failed marks read is a 500, never a customer shown untouched", async () => {
    st.deals = { data: [{ status: "won", close_date: null }], error: null };
    st.marks = { data: null, error: { message: "boom" } };
    expect((await get()).status).toBe(500);
  });
  it("marks a step on the list under its listed name, as the caller", async () => {
    expect((await post({ step: " kickoff ", done: true })).status).toBe(200);
    expect(st.rows).toEqual([{ company_id: "co1", account_id: AID, step: "Kickoff", done: true, actor_id: "u1" }]);
  });
  it("a step not on the list is refused before the database", async () => {
    expect((await post({ step: "Invented", done: true })).status).toBe(400);
    expect(st.rows).toEqual([]);
  });
  it("an account the caller can't see is a 404 (the policy refused it)", async () => {
    st.insertError = { code: "42501", message: "rls" };
    expect((await post({ step: "Live", done: true })).status).toBe(404);
  });
  it("a bad account id is a 404 and reads nothing", async () => {
    const r = await GET(new NextRequest("http://x/api"), { params: Promise.resolve({ aid: "nope" }) });
    expect(r.status).toBe(404);
  });
});
