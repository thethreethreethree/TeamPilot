import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/sales-session/[id]/outcome — records the call outcome + (new) the deal value, the Layer-1
 * KPI source. Locks: the deal value is threaded through to setSessionOutcome, and a bad outcome is rejected
 * by the schema. getSession's RLS read is the access check (kept real-shaped via a mock returning a session).
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
// 0472: the call-outcome agents run after the answer — collected here, and the runner is a spy.
const hooks = vi.hoisted(() => ({ afters: [] as Array<() => unknown>, fire: vi.fn(async () => {}) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (f: () => unknown) => hooks.afters.push(f) }));
vi.mock("@/lib/coach/remote/engage/agents", () => ({ fireRecordedCallOutcome: hooks.fire }));
vi.mock("@/lib/coach/gamification/notify", () => ({ notifyDealClosed: vi.fn(async () => {}) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
// readBody is REAL — it validates with the route's zod schema and returns a NextResponse(400) on failure,
// which is exactly what the route checks for. Mocking it would bypass the schema we want to lock.
vi.mock("@/lib/data/salesCoach", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/data/salesCoach")>();
  return { ...actual, getSession: vi.fn(), setSessionOutcome: vi.fn() };
});

import { createClient } from "@/lib/supabase/server";
import { getSession, setSessionOutcome } from "@/lib/data/salesCoach";
import { POST } from "../outcome/route";

const call = (body: unknown) =>
  POST({ json: async () => body, headers: { get: () => null } } as unknown as Parameters<typeof POST>[0], {
    params: Promise.resolve({ id: "s1" }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  });
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "s1", companyId: "co1" });
  hooks.afters = [];
  (setSessionOutcome as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "s1", outcome: "sold", dealValue: 2500 });
});

describe("POST /outcome", () => {
  it("threads outcome + dealValue through to setSessionOutcome", async () => {
    const res = await call({ outcome: "sold", dealValue: 2500 });
    expect(res.status).toBe(200);
    expect((setSessionOutcome as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({
      sessionId: "s1",
      outcome: "sold",
      dealValue: 2500,
      actorId: "u1",
    });
  });

  it("records an outcome without a deal value (dealValue optional)", async () => {
    const res = await call({ outcome: "no_sale" });
    expect(res.status).toBe(200);
    const arg = (setSessionOutcome as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as { dealValue?: number };
    expect(arg.dealValue).toBeUndefined();
  });

  it("0472: a saved outcome runs the call-outcome agents after the answer; a refused one runs none", async () => {
    expect((await call({ outcome: "no_sale" })).status).toBe(200);
    expect(hooks.fire).not.toHaveBeenCalled();
    for (const f of hooks.afters.splice(0)) await f();
    expect(hooks.fire).toHaveBeenCalledWith(null, { companyId: "co1", sessionId: "s1", outcome: "no_sale" });
    (setSessionOutcome as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    expect((await call({ outcome: "sold" })).status).toBe(500);
    expect(hooks.afters).toEqual([]);
  });

  it("rejects a negative deal value (schema)", async () => {
    const res = await call({ outcome: "sold", dealValue: -5 });
    expect(res.status).toBe(400);
    expect(setSessionOutcome).not.toHaveBeenCalled();
  });
});
