import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/focus-deals (gap C-DEAL-76). Pins: managers only; the chosen team narrows (never widens) the
 * caller's deals; at-risk open deals, biggest first; a failed deals or limits read is a 500, never "nothing to review".
 */
// The company's day (revenue/daily companyToday) is tested on its own; these tests keep the UTC date they were written with.
vi.mock("@/lib/coach/remote/revenue/daily", () => ({
  companyToday: async () => new Date().toISOString().slice(0, 10),
  companyTimeZone: async () => "UTC",
  dayIn: () => new Date().toISOString().slice(0, 10),
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const st = vi.hoisted(() => ({ manager: true, members: null as Set<string> | null, limitsFail: false }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: "m1", companyId: "co1" } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => true) }));
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn(async () => ({ ok: true, members: st.members })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn() }));
vi.mock("@/lib/coach/remote/revenue/riskLimits", async (orig) => {
  const { DEFAULT_RISK_LIMITS } = await import("@/lib/coach/remote/dealRisk");
  void orig;
  return { readRiskLimits: vi.fn(async () => { if (st.limitsFail) throw new Error("x"); return { limits: DEFAULT_RISK_LIMITS, custom: false }; }) };
});

import { listProspects } from "@/lib/coach/remote/prospects";
import { GET } from "../route";

const req = { nextUrl: new URL("http://x/api/coach/remote/focus-deals") } as never;
const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
// Two serious reasons (no next call + overdue to-do) → at risk.
const risky = (id: string, repId: string, amount: number | null) => ({
  id, name: id.toUpperCase(), repId, status: "open", amount, nextCallDate: null, lastCallAt: day(2), createdAt: day(20), nextTodo: { due: day(5).slice(0, 10) },
});
const healthy = { id: "h", name: "H", repId: "r1", status: "open", amount: 99999, nextCallDate: day(-3).slice(0, 10), lastCallAt: day(1), createdAt: day(20), nextTodo: { due: day(-5).slice(0, 10) } };

beforeEach(() => {
  st.manager = true;
  st.members = null;
  st.limitsFail = false;
  vi.mocked(listProspects).mockResolvedValue([risky("a", "r1", 500), risky("b", "r2", 9000), risky("c", "r1", null), healthy, { ...risky("w", "r1", 50000), status: "won" }] as never);
});

describe("GET focus-deals (C-DEAL-76)", () => {
  it("a rep gets 403", async () => {
    st.manager = false;
    expect((await GET(req)).status).toBe(403);
  });
  it("at-risk open deals only, biggest first, an unpriced one last", async () => {
    const j = await (await GET(req)).json();
    expect(j.count).toBe(3);
    expect(j.amount).toBe(9500);
    expect(j.top.map((d: { id: string }) => d.id)).toEqual(["b", "a", "c"]);
    expect(j.top[0].repId).toBe("r2");
    expect(j.top[0].reasons.length).toBeGreaterThanOrEqual(2);
  });
  it("the chosen team narrows the deals", async () => {
    st.members = new Set(["r1"]);
    const j = await (await GET(req)).json();
    expect(j.top.map((d: { id: string }) => d.id)).toEqual(["a", "c"]);
  });
  it("a failed deals or limits read is a 500", async () => {
    vi.mocked(listProspects).mockResolvedValueOnce(null);
    expect((await GET(req)).status).toBe(500);
    st.limitsFail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(req)).status).toBe(500);
  });
});
