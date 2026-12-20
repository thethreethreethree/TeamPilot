import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/prospects/:pid/dry-run (Phase 14c; Gong F17.12). Pins: the deal is read through the caller's
 * access (not visible → 404); a closed deal has no next call (409); a brief that quotes a call hidden from the reader
 * isn't used; a failed read is a 500, never a practice built as if the deal had nothing.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const st = vi.hoisted(() => ({
  deal: { id: "d1", name: "Dana Reyes", organization: "Acme", status: "open", stage_label: "Proposal", next_call_date: "2026-12-03" } as Record<string, unknown> | null,
  hidden: new Set<string>(),
  briefError: null as null | { code: string; message: string },
  contactsFail: false,
}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/revenue/briefAccess", () => ({ notOpenableBy: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => ({
  contactsOfDeal: vi.fn(async () => {
    if (st.contactsFail) throw new Error("boom");
    return [{ id: "c1", name: "Dana Reyes", title: "VP Operations", role: "decision_maker", rank: "vp", accountId: null }];
  }),
}));
const client = {
  from: (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) b[m] = () => b;
    b.maybeSingle = async () =>
      table === "remote_prospects_current"
        ? { data: st.deal, error: null }
        : st.briefError
          ? { data: null, error: st.briefError }
          : { data: { basis: "s1:1", brief: { standing: "Dana is close.", happened: [], risks: [{ text: "Price", cites: [] }], next: [{ text: "Book the install", cites: [] }] }, created_at: "2026-11-29T00:00:00Z" }, error: null };
    return b;
  },
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

import { GET } from "../route";
const PID = "00000000-0000-4000-8000-000000000001";
const get = () => GET(new Request("http://x") as never, { params: Promise.resolve({ pid: PID }) });

beforeEach(() => {
  st.deal = { id: "d1", name: "Dana Reyes", organization: "Acme", status: "open", stage_label: "Proposal", next_call_date: "2026-12-03" };
  st.hidden = new Set();
  st.briefError = null;
  st.contactsFail = false;
});

describe("practice the next call", () => {
  it("built from the deal and its brief, without names", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ hasBrief: true, focus: "Book the install" });
    expect(JSON.stringify(j)).not.toMatch(/Dana|Reyes|Acme/);
  });
  it("a brief quoting a call hidden from the reader isn't used", async () => {
    st.hidden = new Set(["s1"]);
    const j = await (await get()).json();
    expect(j.hasBrief).toBe(false);
    expect(j.situation).toContain("no brief for this deal yet");
  });
  it("a deal the caller can't see is a 404; a closed one a 409", async () => {
    st.deal = null;
    expect((await get()).status).toBe(404);
    st.deal = { id: "d1", status: "won" };
    expect((await get()).status).toBe(409);
  });
  it("a failed read is a 500", async () => {
    st.contactsFail = true;
    expect((await get()).status).toBe(500);
    st.contactsFail = false;
    st.briefError = { code: "XX000", message: "boom" };
    expect((await get()).status).toBe(500);
  });
});
