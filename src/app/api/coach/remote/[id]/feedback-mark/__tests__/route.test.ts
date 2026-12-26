import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/:id/feedback-mark (RSS Phase 14a, 0415; Gong F16.3). Pins: a manager over the rep marks a finished
 * call, through their own access (the insert carries them as manager and the call's rep); the rep can't mark their own
 * call; a refused insert (42501) is a plain 403; taking a mark back leaves it out; the latest row per manager decides.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ userId: "mgr1" }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: auth.userId, companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (auth.userId === "mgr1" ? { userId: "mgr1", companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => true) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: "s1", companyId: "co1", agentId: "rep1", context: "phone", status: "complete" })) }));

const db = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  insertError: null as null | { code: string; message: string },
  inserted: [] as Array<Record<string, unknown>>,
}));
const client = {
  from: () => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) b[m] = () => b;
    b.range = async (f: number, t: number) => ({ data: db.rows.slice(f, t + 1), error: null });
    b.insert = async (row: Record<string, unknown>) => {
      if (db.insertError) return { error: db.insertError };
      db.inserted.push(row);
      db.rows.push({ id: db.rows.length + 1, session_id: row.session_id, rep_id: row.rep_id, manager_id: row.manager_id, withdrawn: row.withdrawn, created_at: "2026-11-30T10:00:00Z" });
      return { error: null };
    };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET, POST } from "../route";

const req = (body?: unknown) =>
  new Request("http://x/api/coach/remote/s1/feedback-mark", body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never;
const params = { params: Promise.resolve({ id: "s1" }) };

beforeEach(() => {
  auth.userId = "mgr1";
  db.rows = [];
  db.insertError = null;
  db.inserted = [];
});

describe("feedback given in person", () => {
  it("a manager over the rep marks the call, as themselves, on the call's rep", async () => {
    const r = await POST(req({}), params);
    expect(r.status).toBe(200);
    expect(db.inserted[0]).toMatchObject({ company_id: "co1", session_id: "s1", rep_id: "rep1", manager_id: "mgr1", withdrawn: false });
    const j = await r.json();
    expect(j.marks).toEqual([{ managerId: "mgr1", at: "2026-11-30T10:00:00.000Z" }]);
  });
  it("taking it back leaves no mark standing", async () => {
    await POST(req({}), params);
    const j = await (await POST(req({ withdraw: true }), params)).json();
    expect(j.marks).toEqual([]);
  });
  it("the rep can't mark their own call", async () => {
    auth.userId = "rep1";
    const r = await POST(req({}), params);
    expect(r.status).toBe(403);
    expect(db.inserted).toEqual([]);
  });
  it("the database refusing (not over this rep) is a plain 403", async () => {
    db.insertError = { code: "42501", message: "new row violates row-level security policy" };
    const r = await POST(req({}), params);
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/manager over this rep/);
  });
  it("extra fields are refused", async () => {
    const r = await POST(req({ withdraw: false, note: "said it at the door" }), params);
    expect(r.status).toBe(400);
  });
  it("GET: a manager may mark; the rep sees the marks but can't", async () => {
    db.rows = [{ id: 1, session_id: "s1", rep_id: "rep1", manager_id: "mgr1", withdrawn: false, created_at: "2026-11-29T10:00:00Z" }];
    const m = await (await GET(req(), params)).json();
    expect(m).toMatchObject({ available: true, canMark: true, mine: false });
    auth.userId = "rep1";
    const r = await (await GET(req(), params)).json();
    expect(r).toMatchObject({ available: true, canMark: false, mine: true, marks: [{ managerId: "mgr1" }] });
  });
});
