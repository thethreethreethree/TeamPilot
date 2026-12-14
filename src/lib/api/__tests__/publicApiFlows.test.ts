import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * POST /api/v1/flows (0433; Gong F24.7). Pinned: the "flows" scope; only a live COMPANY flow, a deal and a contact of the
 * key's company (one 404 for any miss); the deal's rep and the key's maker on the enrolment; an opt-out refuses (the
 * app's rule, optOut.ts) and a failed opt-out read adds nobody; unassign appends 'remove' at the current step, and an
 * ended enrolment is 409. Every read is pinned to the key's company.
 */
const F = "11111111-1111-4111-8111-111111111111";
const D = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const E = "44444444-4444-4444-8444-444444444444";
const st = vi.hoisted(() => ({
  auth: null as unknown,
  scope: "" as string,
  rows: {} as Record<string, unknown>,
  lists: {} as Record<string, unknown[]>,
  fail: "" as string,
  dupe: false,
  eqs: [] as Array<[string, string, unknown]>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/publicApi", () => ({ authenticateApiKey: vi.fn(async (_r: unknown, scope: string) => ((st.scope = scope), st.auth)), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("../publicApi", () => ({ authenticateApiKey: vi.fn(async (_r: unknown, scope: string) => ((st.scope = scope), st.auth)), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("@/lib/api/publicApiRead", () => ({ readResource: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "is", "in", "order", "limit", "range"]) q[m] = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), q);
      const err = st.fail === table ? { message: "boom" } : null;
      q.maybeSingle = async () => ({ data: err ? null : (st.rows[table] ?? null), error: err });
      q.then = (r: (v: unknown) => unknown) => r({ data: err ? null : (st.lists[table] ?? []), error: err });
      q.insert = (row: Record<string, unknown>) => {
        st.inserts.push({ table, row });
        const e = st.dupe ? { code: "23505", message: "dupe" } : null;
        return Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: e ? null : { id: "new-en" }, error: e }) }) });
      };
      return q;
    },
  }),
}));
import { POST } from "@/app/api/v1/flows/route";
const call = (b: unknown) => POST(new Request("http://x/api/v1/flows", { method: "POST", body: JSON.stringify(b) }));
const assign = () => call({ action: "assign", flowId: F, dealId: D, contactId: C });
const steps = [{ kind: "call", delay: { amount: 0, unit: "business_days" }, title: "Call" }, { kind: "email", delay: { amount: 1, unit: "business_days" }, title: "Mail" }];
beforeEach(() => {
  st.auth = { keyId: "k1", companyId: "co1", createdBy: "admin-1", scopes: ["read", "flows"] };
  st.rows = { engage_flows: { id: F, steps }, remote_prospects_current: { id: D, rep_id: "rep-1" }, contacts: { id: C }, deal_contacts_current: { role: "user" }, engage_enrolments: { id: E, flow_id: F, created_at: "2026-12-01T10:00:00Z" } };
  st.lists = {};
  st.fail = "";
  st.dupe = false;
  st.eqs = [];
  st.inserts = [];
});

describe("POST /api/v1/flows", () => {
  it("E38: a contact not on that deal now (taken off, or never on) is 409; a failed read 500 — nothing added", async () => {
    st.rows.deal_contacts_current = { role: "removed" };
    expect((await assign()).status).toBe(409);
    st.rows.deal_contacts_current = null;
    expect((await assign()).status).toBe(409);
    st.rows.deal_contacts_current = { role: "user" }; st.fail = "deal_contacts_current";
    expect((await assign()).status).toBe(500);
    expect(st.inserts).toEqual([]);
    expect(st.eqs).toContainEqual(["deal_contacts_current", "company_id", "co1"]);
  });
  it("needs the flows scope", async () => {
    st.auth = NextResponse.json({ error: "That key can't use the flows API." }, { status: 403 });
    expect((await assign()).status).toBe(403);
    expect(st.scope).toBe("flows");
    expect(st.inserts).toEqual([]);
  });
  it("assigns as the deal's rep, made by the key's maker; a live company flow only; pinned to the company", async () => {
    const r = await assign();
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ id: "new-en" });
    expect(st.inserts).toEqual([{ table: "engage_enrolments", row: { company_id: "co1", flow_id: F, prospect_id: D, contact_id: C, rep_id: "rep-1", created_by: "admin-1" } }]);
    expect(st.eqs).toContainEqual(["engage_flows", "is_company", true]);
    for (const t of ["engage_flows", "remote_prospects_current", "contacts"]) expect(st.eqs).toContainEqual([t, "company_id", "co1"]);
  });
  it.each(["engage_flows", "remote_prospects_current", "contacts"])("no %s in the company: 404, nothing added", async (t) => {
    st.rows[t] = null;
    expect((await assign()).status).toBe(404);
    expect(st.inserts).toEqual([]);
  });
  it("someone who asked not to be contacted: 409; a failed opt-out read: 500 — nothing added either way", async () => {
    st.lists = { engage_enrolments: [{ id: "old", contact_id: C }], engage_activities: [{ enrolment_id: "old" }] };
    expect((await assign()).status).toBe(409);
    st.lists = { engage_enrolments: [{ id: "old", contact_id: C }] };
    st.fail = "engage_activities";
    expect((await assign()).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  it("already in the flow: 409", async () => {
    st.dupe = true;
    expect((await assign()).status).toBe(409);
  });
  it("bad body: 400", async () => {
    expect((await call({ action: "assign", flowId: "x" })).status).toBe(400);
    expect((await call({ action: "delete", enrolmentId: E })).status).toBe(400);
  });
  it("unassign appends 'remove' at the current step, as the key's maker", async () => {
    st.lists = { engage_activities: [{ step_index: 0, action: "complete_step", created_at: "2026-12-01T11:00:00Z" }] };
    const r = await call({ action: "unassign", enrolmentId: E });
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([{ table: "engage_activities", row: { company_id: "co1", enrolment_id: E, step_index: 1, action: "remove", outcome: null, note: null, actor_id: "admin-1" } }]);
    expect(st.eqs).toContainEqual(["engage_enrolments", "company_id", "co1"]);
  });
  it("unassign of an ended enrolment is 409; an unknown one 404", async () => {
    st.lists = { engage_activities: [{ step_index: 0, action: "remove", created_at: "2026-12-01T11:00:00Z" }] };
    expect((await call({ action: "unassign", enrolmentId: E })).status).toBe(409);
    st.rows.engage_enrolments = null;
    expect((await call({ action: "unassign", enrolmentId: E })).status).toBe(404);
    expect(st.inserts).toEqual([]);
  });
});
