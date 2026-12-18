import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Saving an agent whose trigger is one of the company's own deal fields (0550, C-AI-19): the field must be on the
 * company's list now; a failed check saves nothing; the amount and close date need no list.
 */
const st = vi.hoisted(() => ({ set: null as Record<string, unknown> | null, setErr: false, inserts: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/coach/remote/engage/agents", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/remote/engage/agents")>()), runAgent: vi.fn() }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit"]) b[m] = () => b;
  b.maybeSingle = async () => (table === "deal_ai_fields_current" ? { data: st.setErr ? null : st.set, error: st.setErr ? { message: "boom" } : null } : { data: null, error: null });
  b.insert = (row: unknown) => { st.inserts.push(row); return { select: () => ({ single: async () => ({ data: { id: "ag1" }, error: null }) }) }; };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { POST } from "../route";
const save = (trigger: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ name: "Budget moved", trigger, actions: [{ kind: "notify", to: "rep" }] }) }));
beforeEach(() => {
  st.set = { fields: [{ id: "budget-ab12cd", name: "Budget" }, { id: "timeline", name: "Timeline" }] };
  st.setErr = false;
  st.inserts = [];
});

describe("agents route: a company field trigger (0550)", () => {
  it("saves a field on the company's list", async () => {
    expect((await save({ kind: "field_changed", field: "custom", field_id: "budget-ab12cd" })).status).toBe(200);
    expect(st.inserts).toHaveLength(1);
  });
  it("refuses a field not on the list, saving nothing", async () => {
    expect((await save({ kind: "field_changed", field: "custom", field_id: "gone-field" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("refuses when the company has no list", async () => {
    st.set = null;
    expect((await save({ kind: "field_changed", field: "custom", field_id: "budget-ab12cd" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("a failed list read is a 500, saving nothing", async () => {
    st.setErr = true;
    expect((await save({ kind: "field_changed", field: "custom", field_id: "budget-ab12cd" })).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  it("the amount needs no list", async () => {
    st.setErr = true;
    expect((await save({ kind: "field_changed", field: "amount" })).status).toBe(200);
    expect(st.inserts).toHaveLength(1);
  });
});
