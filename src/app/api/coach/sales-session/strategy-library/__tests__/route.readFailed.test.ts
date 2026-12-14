import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/sales-session/strategy-library — a failed playbook or product read is said (methodologyFailed /
 * productFailed, review 2026-12-14), never left to read as "your team hasn't added a playbook yet".
 */
const st = vi.hoisted(() => ({ corpus: vi.fn(), sessions: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/v5/salesKnowledgeBase", () => ({ getSalesKnowledgeBase: () => [] }));
vi.mock("@/lib/data/salesCoach", () => ({ getCurrentSalesCorpus: st.corpus, listAgentSessions: st.sessions }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: { company_id: "co1" }, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    return { auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => q };
  }),
}));

import { GET } from "../route";

const call = async () => (await GET({ headers: { get: () => null } } as unknown as Parameters<typeof GET>[0])).json();

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("strategy library — the playbook", () => {
  it("a failed playbook read says so; the product still loads", async () => {
    st.corpus.mockImplementation(async (_c: string, kind: string) => {
      if (kind === "methodology") throw new Error("Failed to load the methodology corpus: timeout");
      return { content: "Fiber 1 Gig", createdAt: "x", createdById: null };
    });
    const d = await call();
    expect(d.methodology).toBeNull();
    expect(d.methodologyFailed).toBe(true);
    expect(d.productFailed).toBe(false);
    expect(d.product).toBe("Fiber 1 Gig");
  });
  it("no playbook yet is not a failure", async () => {
    st.corpus.mockResolvedValue(null);
    const d = await call();
    expect(d.methodologyFailed).toBe(false);
    expect(d.productFailed).toBe(false);
  });
});

describe("strategy library — session labels", () => {
  it("a failed session read is logged with its reason and the page still answers", async () => {
    st.corpus.mockResolvedValue(null);
    st.sessions.mockRejectedValueOnce(new Error("Failed to load the agent's sessions: timeout"));
    const d = await call();
    expect(Array.isArray(d.correctLines)).toBe(true);
    const lines = vi.mocked(console.error).mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes("session labels not loaded") && l.includes("timeout"))).toBe(true);
  });
});
