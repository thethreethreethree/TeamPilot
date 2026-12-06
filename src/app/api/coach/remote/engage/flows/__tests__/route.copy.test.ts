import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/engage/flows POST — F24.3: an email step may copy the manager; any other step may not (400). */
const st = vi.hoisted(() => ({ inserts: [] as Array<Record<string, unknown>> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "11111111-1111-4111-8111-111111111111", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        st.inserts.push(row);
        return { select: () => ({ single: async () => ({ data: { id: "f1" }, error: null }) }) };
      },
    }),
  }),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }));
const email = { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", body: "Hello" };
beforeEach(() => (st.inserts = []));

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
