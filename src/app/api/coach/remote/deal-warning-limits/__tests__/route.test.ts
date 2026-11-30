import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { DEFAULT_RISK_LIMITS } from "@/lib/coach/remote/dealRisk";

/** /api/coach/remote/deal-warning-limits (0407). Pinned: bad limits refused before a write; the database decides who may write (42501 → 403); a write is the caller's company and person. */
const st = vi.hoisted(() => ({ ctx: { userId: "u1", companyId: "co1", isAdmin: false } as Record<string, unknown> | null, insertError: null as unknown, inserts: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: () => ({ insert: async (row: unknown) => (st.inserts.push(row), { error: st.insertError }) }) }) }));
import { POST } from "../route";

const post = (b: unknown) => POST(new NextRequest("http://x/api/coach/remote/deal-warning-limits", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
beforeEach(() => {
  st.ctx = { userId: "u1", companyId: "co1", isAdmin: false };
  st.insertError = null;
  st.inserts = [];
});
describe("saving warning limits", () => {
  it("out-of-range or missing limits → 400, nothing written", async () => {
    expect((await post({ ...DEFAULT_RISK_LIMITS, quietDays: 0 })).status).toBe(400);
    expect((await post({ quietDays: 5 })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("the caller's company and person; refused by the database → 403", async () => {
    expect((await post({ ...DEFAULT_RISK_LIMITS, quietDays: 10 })).status).toBe(200);
    expect(st.inserts[0]).toMatchObject({ company_id: "co1", actor_id: "u1", quiet_days: 10 });
    st.insertError = { code: "42501", message: "rls" };
    expect((await post(DEFAULT_RISK_LIMITS)).status).toBe(403);
  });
  it("signed out → 401", async () => {
    st.ctx = null;
    expect((await post(DEFAULT_RISK_LIMITS)).status).toBe(401);
  });
});
