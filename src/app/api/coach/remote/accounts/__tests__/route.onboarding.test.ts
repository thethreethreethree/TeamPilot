import { describe, it, expect, vi, beforeEach } from "vitest";

/** GET /api/coach/remote/accounts — each customer carries its onboarding (0541, C-CS-08); a failed read says so. */
const recent = new Date(Date.now() - 86_400_000).toISOString();
const st = vi.hoisted(() => ({ marksFail: false }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/coach/remote/revenue/accountHealthList", () => ({ accountHealthFor: vi.fn(async () => new Map()) }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => ({
  AccountReadError: class extends Error {},
  listAccounts: vi.fn(async () => ({
    capped: false,
    accounts: [
      { id: "a1", name: "Customer", wonDeals: 1, wonAt: recent.slice(0, 10) },
      { id: "a2", name: "Prospect", wonDeals: 0, wonAt: null },
    ],
  })),
}));
vi.mock("@/lib/coach/remote/revenue/onboardingRead", () => ({
  loadOnboardingSteps: vi.fn(async () => ["Kickoff", "Live"]),
  onboardingMarks: vi.fn(async (_db: unknown, ids: string[]) => {
    if (st.marksFail) throw new Error("boom");
    expect(ids).toEqual(["a1"]);
    return new Map([["a1", [{ step: "Kickoff", done: true, created_at: recent }]]]);
  }),
}));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = async () => (await GET(new NextRequest("http://x/api/coach/remote/accounts?scope=team"))).json();
beforeEach(() => { st.marksFail = false; });

describe("accounts list onboarding", () => {
  it("a customer carries its onboarding; a non-customer carries none and isn't read", async () => {
    const body = await get();
    expect(body.onboardingFailed).toBe(false);
    expect(body.accounts[0].onboarding).toEqual({ status: "onboarding", done: 1, total: 2 });
    expect(body.accounts[1].onboarding).toBeNull();
  });
  it("a failed onboarding read says so and the list still loads", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    st.marksFail = true;
    const body = await get();
    expect(body.onboardingFailed).toBe(true);
    expect(body.accounts).toHaveLength(2);
    expect(body.accounts[0].onboarding).toBeNull();
  });
});
