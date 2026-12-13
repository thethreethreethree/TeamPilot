import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/engage/templates (0466; C-ENG-18). Pinned: lists the caller's and the company's; a new template
 * gets a fresh id and the caller as owner; a version keeps the first owner; kind and sharing can't change; a refused
 * insert (42501) is said in words; remove appends a removed row; a failed read is a 500.
 */
const st = vi.hoisted(() => ({
  list: { data: [] as unknown, error: null as null | { message: string } },
  one: null as unknown,
  inserts: [] as Array<Record<string, unknown>>,
  insertError: null as null | { code: string; message: string },
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: st.one, error: null });
      q.then = (r: (v: unknown) => unknown) => r(st.list);
      // The list is paged: the first page holds the rows, later pages are empty.
      q.range = async (f: number) => (f === 0 || st.list.error ? st.list : { data: [], error: null });
      q.insert = async (row: Record<string, unknown>) => (st.inserts.push(row), { error: st.insertError });
      return q;
    },
  }),
}));
import { GET, POST } from "../route";

const ID = "11111111-1111-4111-8111-111111111111";
const post = (b: unknown) => POST(new Request("http://x/api/coach/remote/engage/templates", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never);
const cur = { template_id: ID, owner_id: "mgr", kind: "template", is_company: true, name: "After demo", subject: "Next steps", body: "Hi {first_name}", updated_at: "2026-12-12T00:00:00Z" };
beforeEach(() => {
  st.list = { data: [], error: null };
  st.one = null;
  st.inserts = [];
  st.insertError = null;
});

describe("email templates", () => {
  it("lists them with mine and company marked; a failed read is a 500", async () => {
    st.list = { data: [cur, { ...cur, template_id: "t2", owner_id: "u1", is_company: false, kind: "snippet", subject: null }], error: null };
    const j = await (await GET(new Request("http://x") as never)).json();
    expect(j.templates.map((t: { mine: boolean; isCompany: boolean; kind: string }) => [t.kind, t.mine, t.isCompany])).toEqual([["template", false, true], ["snippet", true, false]]);
    st.list = { data: null, error: { message: "boom" } };
    expect((await GET(new Request("http://x") as never)).status).toBe(500);
  });
  it("a new template: a fresh id, the caller as owner; a snippet carries no subject", async () => {
    const r = await post({ action: "save", kind: "snippet", name: "Sign-off", subject: "ignored", body: "Thanks, {my_name}", isCompany: false });
    expect(r.status).toBe(200);
    const { id } = await r.json();
    expect(st.inserts[0]).toEqual({ template_id: id, company_id: "co1", owner_id: "u1", actor_id: "u1", kind: "snippet", is_company: false, name: "Sign-off", subject: null, persona: null, body: "Thanks, {my_name}", removed: false });
  });
  it("a new version keeps the first owner; kind or sharing can't change; unseen is 404", async () => {
    st.one = cur;
    expect((await post({ action: "save", id: ID, kind: "template", name: "After demo", subject: "Next", body: "Hello", isCompany: true })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ template_id: ID, owner_id: "mgr", actor_id: "u1", subject: "Next" });
    expect((await post({ action: "save", id: ID, kind: "snippet", name: "x", body: "y", isCompany: true })).status).toBe(400);
    expect((await post({ action: "save", id: ID, kind: "template", name: "x", body: "y", isCompany: false })).status).toBe(400);
    st.one = null;
    expect((await post({ action: "save", id: ID, kind: "template", name: "x", body: "y", isCompany: true })).status).toBe(404);
  });
  it("0475: a call script keeps its persona and no subject; an email template never takes a persona", async () => {
    expect((await post({ action: "save", kind: "script", name: "Ops opener", subject: "ignored", persona: "VP Operations", body: "Ask how {company} plans shifts", isCompany: false })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ kind: "script", subject: null, persona: "VP Operations", body: "Ask how {company} plans shifts" });
    expect((await post({ action: "save", kind: "script", name: "Anyone", persona: "  ", body: "Hello", isCompany: false })).status).toBe(200);
    expect(st.inserts[1]).toMatchObject({ kind: "script", persona: null });
    expect((await post({ action: "save", kind: "template", name: "x", subject: "s", persona: "VP Operations", body: "y", isCompany: false })).status).toBe(200);
    expect(st.inserts[2]).toMatchObject({ kind: "template", persona: null });
    expect((await post({ action: "save", kind: "script", name: "x", persona: "p".repeat(81), body: "y", isCompany: false })).status).toBe(400);
    st.list = { data: [{ ...cur, kind: "script", subject: null, persona: "Office manager" }], error: null };
    const j = await (await GET(new Request("http://x") as never)).json();
    expect(j.templates[0]).toMatchObject({ kind: "script", persona: "Office manager" });
  });
  it("a refused write says who may make it", async () => {
    st.insertError = { code: "42501", message: "rls" };
    const r = await post({ action: "save", kind: "template", name: "x", body: "y", isCompany: true });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/Only a manager or admin/);
  });
  it("remove appends a removed row with the template's owner and kind", async () => {
    st.one = cur;
    expect((await post({ action: "remove", id: ID })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ template_id: ID, owner_id: "mgr", kind: "template", is_company: true, removed: true, body: null });
  });
});
