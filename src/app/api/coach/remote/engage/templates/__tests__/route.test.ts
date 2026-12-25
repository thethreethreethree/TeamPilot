import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/engage/templates (0466; C-ENG-18). Pinned: lists the caller's and the company's; a new template
 * gets a fresh id and the caller as owner; a version keeps the first owner; kind and sharing can't change; a refused
 * insert (42501) is said in words; remove appends a removed row; a failed read is a 500.
 */
const st = vi.hoisted(() => ({
  list: { data: [] as unknown, error: null as null | { message: string; code?: string } },
  // 0596 not applied: a read naming link_url fails as Postgres says a missing column; the read without it works.
  noLinkColumn: false,
  selects: [] as string[],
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
      let cols = "";
      const missing = () => (st.noLinkColumn && cols.includes("link_url") ? { data: null, error: { code: "42703", message: "column email_templates_current.link_url does not exist" } } : null);
      for (const m of ["eq", "order", "limit"]) q[m] = () => q;
      q.select = (c: string) => ((cols = c), st.selects.push(c), q);
      q.maybeSingle = async () => missing() ?? { data: st.one, error: null };
      q.then = (r: (v: unknown) => unknown) => r(st.list);
      // The list is paged: the first page holds the rows, later pages are empty.
      q.range = async (f: number) => missing() ?? (f === 0 || st.list.error ? st.list : { data: [], error: null });
      q.insert = async (row: Record<string, unknown>) => (st.inserts.push(row), { error: st.noLinkColumn && "link_url" in row ? { code: "PGRST204", message: "Could not find the 'link_url' column of 'email_templates' in the schema cache" } : st.insertError });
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
  st.noLinkColumn = false;
  st.selects = [];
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

  // C-ENAB-43 (0596): collateral.
  const deck = { action: "save", kind: "collateral", name: "Pricing one-pager", subject: "ignored", persona: "ignored", linkUrl: " https://files.example.com/p.pdf ", body: "Send after a pricing question", isCompany: true };
  it("collateral keeps its https link, no subject and no persona; other kinds never take a link; the list carries it", async () => {
    expect((await post(deck)).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ kind: "collateral", is_company: true, subject: null, persona: null, link_url: "https://files.example.com/p.pdf", body: "Send after a pricing question" });
    expect((await post({ action: "save", kind: "snippet", name: "x", linkUrl: "https://files.example.com/p.pdf", body: "y", isCompany: false })).status).toBe(200);
    expect("link_url" in st.inserts[1]!).toBe(false);
    st.list = { data: [{ ...cur, kind: "collateral", subject: null, link_url: "https://files.example.com/p.pdf" }], error: null };
    const j = await (await GET(new Request("http://x") as never)).json();
    expect(j.templates[0]).toMatchObject({ kind: "collateral", linkUrl: "https://files.example.com/p.pdf" });
  });
  it("collateral without a safe https link is refused in words before anything is written", async () => {
    for (const linkUrl of [undefined, "http://files.example.com/p.pdf", "javascript:alert(1)", "https://files.example.com/a b"]) {
      const r = await post({ ...deck, linkUrl });
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatch(/starts with https/);
    }
    expect(st.inserts).toEqual([]);
  });
  it("before 0596 is applied: the library still lists (read without links); a collateral save says why; a snippet still saves", async () => {
    st.noLinkColumn = true;
    st.list = { data: [cur], error: null };
    const r = await GET(new Request("http://x") as never);
    expect(r.status).toBe(200);
    expect((await r.json()).templates[0]).toMatchObject({ id: ID, linkUrl: null });
    expect(st.selects.some((c) => !c.includes("link_url"))).toBe(true);
    const c = await post(deck);
    expect(c.status).toBe(503);
    expect((await c.json()).error).toMatch(/isn't installed/);
    expect((await post({ action: "save", kind: "snippet", name: "x", body: "y", isCompany: false })).status).toBe(200);
    st.one = cur;
    expect((await post({ action: "remove", id: ID })).status).toBe(200);
  });
  it("another failed read is still a 500, never read again without links", async () => {
    st.list = { data: null, error: { message: "boom", code: "XX000" } };
    expect((await GET(new Request("http://x") as never)).status).toBe(500);
    expect(st.selects.every((c) => c.includes("link_url"))).toBe(true);
  });
});
