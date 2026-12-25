import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/agents/policy (C-PLAT-03). GET reads through the caller's client and never shows a failed read
 * as "no policy". PUT appends through the caller's client (the table's insert policy decides who may; a refusal is a 403 in
 * words, nothing audited), checks the lists first, and audits a change that landed.
 */
const st = vi.hoisted(() => ({
  auth: { userId: "adm", companyId: "co1", isAdmin: true } as Record<string, unknown> | null,
  read: { data: [] as unknown[], error: null as unknown },
  insertErr: null as Record<string, unknown> | null,
  inserts: [] as Array<Record<string, unknown>>,
  audits: [] as unknown[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_a: unknown, e: unknown) => { st.audits.push(e); return true; }) }));
const q = () => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) b[m] = () => b;
  b.limit = async () => st.read;
  b.insert = (row: Record<string, unknown>) => {
    st.inserts.push(row);
    return { select: () => ({ single: async () => (st.insertErr ? { data: null, error: st.insertErr } : { data: { ...row, created_at: "2026-12-25T10:00:00Z" }, error: null }) }) };
  };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { GET, PUT } from "../route";

const put = (body: unknown) => PUT(new NextRequest("http://x/api/coach/remote/agents/policy", { method: "PUT", body: typeof body === "string" ? body : JSON.stringify(body) }));
beforeEach(() => {
  st.auth = { userId: "adm", companyId: "co1", isAdmin: true };
  st.read = { data: [], error: null };
  st.insertErr = null;
  st.inserts = [];
  st.audits = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET the agent policy", () => {
  it("no row: no policy, with who may change it and the kinds", async () => {
    const r = await GET(new NextRequest("http://x/api"));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ policy: null, canManage: true, kinds: expect.arrayContaining(["todo", "webhook"]) });
  });
  it("the newest row is the policy; a manager who isn't an admin can't manage it", async () => {
    st.auth = { userId: "mgr", companyId: "co1", isAdmin: false };
    st.read = { data: [{ blocked_actions: ["webhook"], approval_actions: ["todo"], set_by: "adm", created_at: "t" }], error: null };
    expect(await (await GET(new NextRequest("http://x/api"))).json()).toMatchObject({ policy: { blocked: ["webhook"], approval: ["todo"] }, canManage: false });
  });
  it("a failed read is a 500 in words, never 'no policy'", async () => {
    st.read = { data: null as never, error: { code: "57014", message: "timeout" } };
    const r = await GET(new NextRequest("http://x/api"));
    expect(r.status).toBe(500);
    expect((await r.json()).error).toBe("Couldn't load your company's agent policy.");
  });
  it("signed out is a 401", async () => {
    st.auth = null;
    expect((await GET(new NextRequest("http://x/api"))).status).toBe(401);
  });
});

describe("PUT the agent policy", () => {
  it("an admin's change is appended as themselves, for their company, and audited", async () => {
    const r = await put({ blocked: ["webhook"], approval: ["todo"] });
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([{ company_id: "co1", blocked_actions: ["webhook"], approval_actions: ["todo"], set_by: "adm" }]);
    expect(await r.json()).toMatchObject({ policy: { blocked: ["webhook"], approval: ["todo"], setAt: "2026-12-25T10:00:00Z" } });
    expect(st.audits).toEqual([expect.objectContaining({ action: "agent_policy.set", companyId: "co1", actorId: "adm", meta: { blocked: ["webhook"], approval: ["todo"] } })]);
  });
  it("refused by the database (not a company admin): a 403 in words, nothing audited", async () => {
    st.auth = { userId: "mgr", companyId: "co1", isAdmin: false };
    st.insertErr = { code: "42501", message: "new row violates row-level security policy" };
    const r = await put({ blocked: ["webhook"], approval: [] });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toBe("Only a company admin can set the agent policy.");
    expect(st.audits).toEqual([]);
  });
  it.each([
    ["an unknown kind", { blocked: ["delete_deal"], approval: [] }],
    ["a kind both blocked and waiting", { blocked: ["todo"], approval: ["todo"] }],
    ["no lists", {}],
  ])("refuses %s before writing", async (_n, body) => {
    expect((await put(body)).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("a body that isn't JSON is a 400", async () => {
    expect((await put("not json")).status).toBe(400);
  });
  it("0597 not applied yet is a 503 that says so; any other failure a 500 in words", async () => {
    st.insertErr = { code: "42P01", message: "missing" };
    expect((await put({ blocked: [], approval: [] })).status).toBe(503);
    st.insertErr = { code: "XX000", message: "boom" };
    const r = await put({ blocked: [], approval: [] });
    expect(r.status).toBe(500);
    expect((await r.json()).error).toBe("Couldn't save the agent policy.");
    expect(st.audits).toEqual([]);
  });
});
