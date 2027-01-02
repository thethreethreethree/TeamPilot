import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * POST /api/v1/meetings (0435; Gong F31.4). Pinned: the "meetings" scope; a deal of the key's company only; the value
 * is the pipeline's own next_call shape (eventValue: a real date, an optional HH:MM, null clears); appended as an event
 * made by the key's maker; a failed read is 500 and writes nothing.
 */
const D = "22222222-2222-4222-8222-222222222222";
const st = vi.hoisted(() => ({
  auth: null as unknown,
  scope: "",
  deal: null as unknown,
  readFail: false,
  eqs: [] as Array<[string, string, unknown]>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("server-only", () => ({}));
// After the reply (review round 76): a booked next call checks the deal's at-risk agents.
const later = vi.hoisted(() => ({ jobs: [] as Array<() => unknown>, atRisk: [] as unknown[] }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: (fn: () => unknown) => later.jobs.push(fn) }));
vi.mock("@/lib/coach/remote/revenue/daily", () => ({ runAtRiskAgentsNow: vi.fn(async (_a: unknown, e: unknown) => (later.atRisk.push(e), { acted: 0 })) }));
vi.mock("@/lib/api/publicApi", () => ({ authenticateApiKey: vi.fn(async (_r: unknown, scope: string) => ((st.scope = scope), st.auth)), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("../publicApi", () => ({ authenticateApiKey: vi.fn(async (_r: unknown, scope: string) => ((st.scope = scope), st.auth)), recordApiUsage: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), q);
      q.maybeSingle = async () => ({ data: st.readFail ? null : st.deal, error: st.readFail ? { message: "boom" } : null });
      q.insert = async (row: Record<string, unknown>) => (st.inserts.push({ table, row }), { error: null });
      return q;
    },
  }),
}));
import { POST } from "@/app/api/v1/meetings/route";
const book = (b: unknown) => POST(new Request("http://x/api/v1/meetings", { method: "POST", body: JSON.stringify(b) }));
beforeEach(() => {
  st.auth = { keyId: "k1", companyId: "co1", createdBy: "admin-1", scopes: ["read", "meetings"] };
  st.deal = { id: D, company_id: "co1" };
  st.readFail = false;
  st.eqs = [];
  st.inserts = [];
  later.jobs = [];
  later.atRisk = [];
});

describe("POST /api/v1/meetings", () => {
  it("needs the meetings scope", async () => {
    st.auth = NextResponse.json({ error: "no" }, { status: 403 });
    expect((await book({ dealId: D, date: "2026-12-10" })).status).toBe(403);
    expect(st.scope).toBe("meetings");
    expect(st.inserts).toEqual([]);
  });
  it("books a date and the rep's local time as the pipeline's next_call event, by the key's maker, pinned", async () => {
    const r = await book({ dealId: D, date: "2026-12-10", time: "14:30" });
    expect(r.status).toBe(200);
    expect(st.inserts).toEqual([{ table: "remote_prospect_events", row: { prospect_id: D, company_id: "co1", kind: "next_call", value: { date: "2026-12-10", time: "14:30" }, actor_id: "admin-1" } }]);
    expect(st.eqs).toContainEqual(["remote_prospects", "company_id", "co1"]);
  });
  it("a date alone, and null to clear", async () => {
    await book({ dealId: D, date: "2026-12-10" });
    await book({ dealId: D, date: null });
    expect(st.inserts.map((i) => i.row.value)).toEqual([{ date: "2026-12-10" }, { date: null }]);
  });
  it.each([
    ["not a real date", { dealId: D, date: "2026-02-31" }],
    ["a bad time", { dealId: D, date: "2026-12-10", time: "25:00" }],
    ["a time with no date", { dealId: D, date: null, time: "10:00" }],
    ["no deal id", { date: "2026-12-10" }],
  ])("%s: 400, nothing written", async (_n, b) => {
    expect((await book(b)).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("a deal the company doesn't have: 404; a failed read: 500 — nothing written", async () => {
    st.deal = null;
    expect((await book({ dealId: D, date: "2026-12-10" })).status).toBe(404);
    st.readFail = true;
    expect((await book({ dealId: D, date: "2026-12-10" })).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  it("a booked next call checks the deal's at-risk agents after the reply; a refused one checks nothing (review round 76)", async () => {
    expect((await book({ dealId: D, date: "2026-12-10" })).status).toBe(200);
    for (const j of later.jobs) await j();
    expect(later.atRisk).toEqual([{ companyId: "co1", prospectId: D }]);
    later.jobs = [];
    later.atRisk = [];
    st.deal = null;
    expect((await book({ dealId: D, date: "2026-12-10" })).status).toBe(404);
    expect(later.jobs).toEqual([]);
  });
});
