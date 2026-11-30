import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/:id/private (Phase 15c, 0418; Gong F9.19). Pins: only the call's rep makes it private or visible,
 * through their own client (0418's insert policy is the gate); a refused insert is a plain 403; audited; GET reports the
 * latest mark and whether the caller may change it.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const st = vi.hoisted(() => ({ user: "rep1", latest: null as null | { private: boolean }, insertError: null as null | { code: string; message: string }, inserted: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: st.user, companyId: "co1" })) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: "s1", companyId: "co1", agentId: "rep1", context: "video" })) }));
const audit = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: audit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const client = {
  from: () => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) b[m] = () => b;
    b.maybeSingle = async () => ({ data: st.latest, error: null });
    b.insert = async (row: Record<string, unknown>) => (st.insertError ? { error: st.insertError } : (st.inserted.push(row), { error: null }));
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET as GET_, POST as POST_ } from "../route";
const GET = async (...a: Parameters<typeof GET_>) => (await GET_(...a))!;
const POST = async (...a: Parameters<typeof POST_>) => (await POST_(...a))!;
const P = { params: Promise.resolve({ id: "s1" }) };
const post = (body: unknown) => POST(new Request("http://x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never, P);

beforeEach(() => {
  st.user = "rep1";
  st.latest = null;
  st.insertError = null;
  st.inserted = [];
  audit.mockClear();
});

describe("make one call private", () => {
  it("the rep makes it private, as themselves on their own call; audited", async () => {
    const r = await post({ private: true });
    expect(r.status).toBe(200);
    expect(st.inserted[0]).toEqual({ company_id: "co1", session_id: "s1", rep_id: "rep1", private: true });
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "call.private" }));
  });
  it("someone else can't", async () => {
    st.user = "mgr1";
    expect((await post({ private: true })).status).toBe(403);
    expect(st.inserted).toEqual([]);
  });
  it("the database refusing is a plain 403", async () => {
    st.insertError = { code: "42501", message: "rls" };
    expect((await post({ private: true })).status).toBe(403);
  });
  it("GET: the latest mark, and who may change it", async () => {
    st.latest = { private: true };
    expect(await (await GET(new Request("http://x") as never, P)).json()).toEqual({ available: true, private: true, canSet: true });
    st.user = "admin1";
    expect(await (await GET(new Request("http://x") as never, P)).json()).toEqual({ available: true, private: true, canSet: false });
  });
});
