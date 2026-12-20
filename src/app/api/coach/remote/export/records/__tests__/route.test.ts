import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/export/records (C-SEC-26): the company's deals, accounts, contacts and deal-person links for the
 * export, a page at a time. Company admins only, company-pinned, a failed read stops the page, each page audited.
 */
type Rec = { table: string; ops: Array<[string, unknown[]]> };
const D1 = "11111111-1111-4111-8111-111111111111";
const C1 = "22222222-2222-4222-8222-222222222222";
const st = vi.hoisted(() => ({
  auth: null as unknown,
  rows: [] as Array<Record<string, unknown>>,
  fail: "" as string,
  fieldSet: null as unknown,
  fieldRows: [] as Array<Record<string, unknown>>,
  hidden: new Set<string>(),
  queries: [] as Rec[],
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.auth) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/companyRecords", async (orig) => ({ ...(await orig<object>()), RECORDS_PAGE: 2 }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const rec: Rec = { table, ops: [] };
      st.queries.push(rec);
      const q: Record<string, unknown> = {};
      q.maybeSingle = async () => (st.fail === table ? { data: null, error: { message: "boom", code: "XX" } } : { data: st.fieldSet, error: null });
      for (const m of ["select", "in", "eq", "neq", "gt", "or", "order"]) q[m] = (...a: unknown[]) => (rec.ops.push([m, a]), q);
      q.limit = async (...a: unknown[]) => (rec.ops.push(["limit", a]), st.fail === table ? { data: null, error: { message: "boom" } } : { data: st.rows, error: null });
      q.range = async (from: number) => {
        if (from > 0) return { data: [], error: null };
        if (st.fail === table) return { data: null, error: { message: "boom" } };
        if (table === "deal_ai_field_values") return { data: st.fieldRows, error: null };
        return table === "profiles" ? { data: [{ id: "r1", full_name: "Dana" }], error: null } : { data: [], error: null };
      };
      return q;
    },
  }),
}));
import { GET } from "../route";
import { recordAudit } from "@/lib/audit/recordAudit";
const get = (q: string) => GET(new Request(`http://x/api/coach/remote/export/records${q}`) as never);
const deal = (id: string) => ({ id, rep_id: "r1", name: "Acme renewal", organization: "Acme", status: null, stage_label: "Proposal", amount: "1200.50", close_date: "2027-01-10", next_call_date: null, source: "Referral", call_count: "3", last_call_at: "2026-12-18T10:00:00Z", account_id: null, created_at: "2026-11-01T00:00:00Z" });
const ops = (t: string) => st.queries.find((q) => q.table === t)!.ops;

beforeEach(() => {
  st.auth = { userId: "admin1", companyId: "co1", isAdmin: true };
  st.rows = [];
  st.fail = "";
  st.fieldSet = null;
  st.fieldRows = [];
  st.hidden = new Set();
  st.queries = [];
  vi.mocked(recordAudit).mockClear();
});

describe("GET /api/coach/remote/export/records", () => {
  it("is for company admins only", async () => {
    st.auth = null;
    expect((await get("?kind=deals")).status).toBe(401);
    st.auth = { userId: "u1", companyId: "co1", isAdmin: false };
    expect((await get("?kind=deals")).status).toBe(403);
    expect(st.queries).toHaveLength(0);
  });

  it("refuses an unknown kind or a bad marker before reading", async () => {
    expect((await get("?kind=calls")).status).toBe(400);
    expect((await get(`?kind=deals&after=${encodeURIComponent("x),id.gt.(")}`)).status).toBe(400);
    expect((await get(`?kind=deal_contacts&after=${D1}`)).status).toBe(400);
    expect(st.queries).toHaveLength(0);
  });

  it("reads deals company-pinned after the marker, names the rep and gives the next marker on a full page", async () => {
    st.rows = [deal(D1), deal(C1)];
    const res = await get(`?kind=deals&after=${D1.toUpperCase()}`);
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(ops("remote_prospects_current")).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(ops("remote_prospects_current")).toContainEqual(["gt", ["id", D1]]);
    expect(ops("profiles")).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(j.rows[0]).toMatchObject({ id: D1, rep: "Dana", status: "open", stage: "Proposal", amount: 1200.5, callCount: 3 });
    expect(j.next).toBe(C1);
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ companyId: "co1", action: "session.export", meta: { kind: "deals", rows: 2, first: false } }));
  });

  it("a short page ends the kind", async () => {
    st.rows = [{ id: C1, name: "Pat", title: "CFO", email: "pat@acme.test", phone: null, account_id: null, created_at: "2026-11-01T00:00:00Z" }];
    const j = await (await get("?kind=contacts")).json();
    expect(j).toMatchObject({ rows: [{ id: C1, email: "pat@acme.test" }], next: null });
  });

  it("deal links page by the deal and person pair and leave out removed people", async () => {
    st.rows = [
      { prospect_id: D1, contact_id: C1, role: "champion", created_at: "2026-11-02T00:00:00Z" },
      { prospect_id: D1, contact_id: D1, role: "user", created_at: "2026-11-02T00:00:00Z" },
    ];
    const j = await (await get(`?kind=deal_contacts&after=${encodeURIComponent(`${D1}|${C1}`)}`)).json();
    const o = ops("deal_contacts_current");
    expect(o).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(o).toContainEqual(["neq", ["role", "removed"]]);
    expect(o).toContainEqual(["or", [`prospect_id.gt.${D1},and(prospect_id.eq.${D1},contact_id.gt.${C1})`]]);
    expect(j.rows[0]).toEqual({ dealId: D1, contactId: C1, role: "champion", addedAt: "2026-11-02T00:00:00Z" });
    expect(j.next).toBe(`${D1}|${D1}`);
  });

  it("a failed read is a 500, never a short page", async () => {
    st.fail = "accounts_current";
    expect((await get("?kind=accounts")).status).toBe(500);
    st.fail = "profiles";
    st.rows = [deal(D1)];
    expect((await get("?kind=deals")).status).toBe(500);
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it("adds the company's own deal fields: replayed values, company-pinned, an AI answer from a hidden call left out", async () => {
    st.rows = [deal(D1)];
    st.fieldSet = { fields: [{ id: "budget", name: "Budget", question: "q", type: "number" }, { id: "pain", name: "Pain", question: "q", type: "text" }] };
    const ev = (id: number, field_id: string, field_type: string, action: string, value: unknown, cites: unknown = null) => ({ id, prospect_id: D1, field_id, field_type, action, value, cites, actor_id: "u1", created_at: "2026-12-01T00:00:00Z" });
    st.fieldRows = [ev(1, "budget", "number", "write", { number: 5000 }), ev(2, "pain", "text", "ai_suggest", { text: "slow installs" }, [{ sessionId: "hid", seq: 1 }])];
    st.hidden = new Set(["hid"]);
    const j = await (await get("?kind=deals")).json();
    expect(ops("deal_ai_fields_current")).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(ops("deal_ai_field_values")).toContainEqual(["eq", ["company_id", "co1"]]);
    expect(j.fields).toEqual([{ id: "budget", name: "Budget" }, { id: "pain", name: "Pain" }]);
    expect(j.rows[0].fields).toEqual({ budget: "5000" });
    st.hidden = new Set();
    const k = await (await get("?kind=deals")).json();
    expect(k.rows[0].fields).toEqual({ budget: "5000", pain: "slow installs" });
  });

  it("a failed field read stops the page", async () => {
    st.rows = [deal(D1)];
    st.fail = "deal_ai_fields_current";
    expect((await get("?kind=deals")).status).toBe(500);
  });
});
