import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/playbooks (0373, 0511 — gap C-ENAB-50). Pinned: GET gives the default and each deal type's own
 * playbook; a failed read is a 500, never "none chosen"; POST with a dealType stores it, without one stores the default.
 */
const st = vi.hoisted(() => ({
  rows: [] as unknown[],
  readError: null as { code?: string; message: string } | null,
  inserts: [] as unknown[],
  insertError: null as { code?: string; message: string } | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "m1", companyId: "co1", isAdmin: true })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      q.limit = async () => ({ data: st.readError ? null : st.rows, error: st.readError });
      q.insert = async (row: unknown) => (st.inserts.push(row), { error: st.insertError });
      return q;
    },
  }),
}));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";
const get = () => GET(new NextRequest("http://x/api/coach/remote/playbooks"));
const post = (b: unknown) => POST(new NextRequest("http://x/api/coach/remote/playbooks", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
const el = [{ letter: "B", name: "Budget", question: "?" }];

beforeEach(() => {
  st.rows = [];
  st.readError = null;
  st.inserts = [];
  st.insertError = null;
});

describe("GET", () => {
  it("allowed: the default and each type's own playbook", async () => {
    st.rows = [{ id: 1, key: "bant", name: "BANT", elements: el, deal_type: null }, { id: 2, key: "spiced", name: "SPICED", elements: el, deal_type: "renewal" }];
    const j = await (await get()).json();
    expect(j.playbook.name).toBe("BANT");
    expect(j.byType).toEqual({ renewal: { key: "spiced", name: "SPICED", elements: el } });
  });
  it("none chosen is null; a failed read is 500, never none chosen", async () => {
    expect((await (await get()).json()).playbook).toBeNull();
    st.readError = { code: "XX000", message: "boom" };
    expect((await get()).status).toBe(500);
  });
});

describe("POST", () => {
  it("with a deal type stores it; without one stores the default", async () => {
    expect((await post({ key: "bant", dealType: "upsell" })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ key: "bant", deal_type: "upsell", company_id: "co1" });
    await post({ key: "bant" });
    expect(st.inserts[1]).not.toHaveProperty("deal_type");
  });
  it("refused: an unknown type is 400; the insert policy's refusal is 403", async () => {
    expect((await post({ key: "bant", dealType: "partner" })).status).toBe(400);
    expect(st.inserts).toHaveLength(0);
    st.insertError = { code: "42501", message: "rls" };
    expect((await post({ key: "bant", dealType: "renewal" })).status).toBe(403);
  });
  it("a deal type can go back to the default (0512): a new row with no elements; the default itself can't", async () => {
    expect((await post({ key: "default", dealType: "renewal" })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ key: "default", deal_type: "renewal", elements: [] });
    expect((await post({ key: "default" })).status).toBe(400);
    expect(st.inserts).toHaveLength(1);
  });
});
