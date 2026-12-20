import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/engage/flows POST — F24.3: an email step may copy the manager; any other step may not (400). */
const st = vi.hoisted(() => ({ inserts: [] as Array<Record<string, unknown>>, live: 0, eqs: [] as Array<[string, unknown]> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "11111111-1111-4111-8111-111111111111", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      // The live-flow count before a save (review 2026-12-20): a chain that resolves to { count }.
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.is = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([c, v]), q);
      q.then = (r: (v: unknown) => unknown) => r({ count: st.live, error: null });
      q.insert = (row: Record<string, unknown>) => {
        st.inserts.push(row);
        return { select: () => ({ single: async () => ({ data: { id: "f1" }, error: null }) }) };
      };
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }));
const email = { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", body: "Hello" };
beforeEach(() => {
  st.inserts = [];
  st.live = 0;
  st.eqs = [];
});

describe("flow steps that copy the manager (F24.3)", () => {
  it("allowed: an email step with cc_manager is stored with it", async () => {
    const r = await post({ name: "Intro", isCompany: false, steps: [{ ...email, copy: "cc_manager" }] });
    expect(r.status).toBeLessThan(300);
    expect((st.inserts[0]!.steps as Array<Record<string, unknown>>)[0]!.copy).toBe("cc_manager");
  });
  it("refused: copy on a call step, or an unknown copy value — 400, nothing stored", async () => {
    expect((await post({ name: "X", isCompany: false, steps: [{ ...email, kind: "call", copy: "cc_manager" }] })).status).toBe(400);
    expect((await post({ name: "X", isCompany: false, steps: [{ ...email, copy: "cc_everyone" }] })).status).toBe(400);
    expect(st.inserts).toHaveLength(0);
  });
});

describe("live-flow ceilings (review 2026-12-20)", () => {
  it("a person at 500 live personal flows is told to retire one, and nothing is stored; 499 saves", async () => {
    st.live = 500;
    const r = await post({ name: "Intro", isCompany: false, steps: [email] });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toContain("500 live personal flows");
    expect(st.inserts).toHaveLength(0);
    expect(st.eqs).toContainEqual(["owner_id", "11111111-1111-4111-8111-111111111111"]);
    st.live = 499;
    expect((await post({ name: "Intro", isCompany: false, steps: [email] })).status).toBeLessThan(300);
  });
  it("company flows have their own ceiling of 1,000", async () => {
    st.live = 1000;
    expect((await post({ name: "Intro", isCompany: true, steps: [email] })).status).toBe(409);
    expect(st.eqs).toContainEqual(["is_company", true]);
    st.live = 999;
    expect((await post({ name: "Intro", isCompany: true, steps: [email] })).status).toBeLessThan(300);
  });
});
