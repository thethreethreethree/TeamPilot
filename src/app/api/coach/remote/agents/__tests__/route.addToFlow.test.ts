import { describe, it, expect, vi, beforeEach } from "vitest";

/** Saving an agent with add_to_flow (0432): only a live flow the manager can use; a failed check saves nothing. */
const st = vi.hoisted(() => ({ flow: null as Record<string, unknown> | null, flowErr: false, inserts: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/coach/remote/engage/agents", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/remote/engage/agents")>()), runAgent: vi.fn() }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit"]) b[m] = () => b;
  b.maybeSingle = async () => (table === "engage_flows" ? { data: st.flowErr ? null : st.flow, error: st.flowErr ? { message: "boom" } : null } : { data: null, error: null });
  b.insert = (row: unknown) => { st.inserts.push(row); return { select: () => ({ single: async () => ({ data: { id: "ag1" }, error: null }) }) }; };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { POST } from "../route";
const F = "11111111-1111-4111-8111-111111111111";
const save = () => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ name: "Lost review", trigger: { kind: "deal_stage", status: "lost" }, actions: [{ kind: "add_to_flow", flow_id: F, role: "champion" }] }) }));
beforeEach(() => {
  st.flow = { id: F, company_id: "co1", owner_id: "mgr", is_company: false, retired_at: null };
  st.flowErr = false;
  st.inserts = [];
});

describe("agents route: add_to_flow", () => {
  it("saves with the manager's own live flow", async () => {
    expect((await save()).status).toBe(200);
    expect(st.inserts).toHaveLength(1);
  });
  it.each([
    ["not visible", null],
    ["retired", { id: F, company_id: "co1", owner_id: "mgr", is_company: false, retired_at: "2026-12-01" }],
  ])("refuses a flow that is %s, saving nothing", async (_n, flow) => {
    st.flow = flow as Record<string, unknown> | null;
    expect((await save()).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("a failed flow check is a 500, saving nothing", async () => {
    st.flowErr = true;
    expect((await save()).status).toBe(500);
    expect(st.inserts).toEqual([]);
  });
  it("a role outside the list is refused by the schema", async () => {
    const r = await POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ name: "x", trigger: { kind: "call_linked" }, actions: [{ kind: "add_to_flow", flow_id: F, role: "removed" }] }) }));
    expect(r.status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
