import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/accounts?pick=1 — the account picker's names (review 2026-12-20). Pinned: it reads only id and
 * name from accounts_current through the caller's client, at most eight, a search escaped and matched by name; it never
 * runs the full list; a failed read is a 500, never an empty picker.
 */
const st = vi.hoisted(() => ({ calls: [] as Array<[string, ...unknown[]]>, fail: false }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({})) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      st.calls.push(["from", t]);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "ilike", "order"]) q[m] = (...a: unknown[]) => (st.calls.push([m, ...a]), q);
      q.limit = async (n: number) => {
        st.calls.push(["limit", n]);
        return st.fail ? { data: null, error: { message: "boom" } } : { data: [{ id: "a1", name: "Acme" }, { id: "a2", name: null }], error: null };
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/remote/revenue/accountHealthList", () => ({ accountHealthFor: vi.fn() }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => ({ AccountReadError: class extends Error {}, listAccounts: vi.fn() }));
vi.mock("@/lib/coach/remote/revenue/onboardingRead", () => ({ loadOnboardingSteps: vi.fn(), onboardingMarks: vi.fn() }));
import { NextRequest } from "next/server";
import { GET } from "../route";
import { listAccounts } from "@/lib/coach/remote/revenue/accounts";
beforeEach(() => {
  st.calls = [];
  st.fail = false;
});

describe("accounts picker", () => {
  it("a search reads eight names by name, escaped, and never the full list", async () => {
    const r = await GET(new NextRequest("http://x/api/coach/remote/accounts?pick=1&q=50%25_off"));
    expect(await r.json()).toEqual({ accounts: [{ id: "a1", name: "Acme" }, { id: "a2", name: "(no name)" }] });
    expect(st.calls).toContainEqual(["from", "accounts_current"]);
    expect(st.calls).toContainEqual(["select", "id, name"]);
    expect(st.calls).toContainEqual(["ilike", "name", "%50\\%\\_off%"]);
    expect(st.calls).toContainEqual(["limit", 8]);
    expect(listAccounts).not.toHaveBeenCalled();
  });
  it("no search lists the newest eight", async () => {
    await GET(new NextRequest("http://x/api/coach/remote/accounts?pick=1"));
    expect(st.calls.some((c) => c[0] === "ilike")).toBe(false);
    expect(st.calls).toContainEqual(["order", "created_at", { ascending: false }]);
  });
  it("a failed read is a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    st.fail = true;
    expect((await GET(new NextRequest("http://x/api/coach/remote/accounts?pick=1&q=a"))).status).toBe(500);
  });
});
