import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/brain/learn — triggers the per-company learning distillation cycle. A thin route
 * (auth + rate-limit, then delegate to runLearningCycle, which is tested at the lib level), but its
 * gate is worth locking: no company context -> 401 and the cycle is NOT run; and the route maps the
 * cycle's { ok } to 200/500 rather than always claiming success.
 */
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/brain/learn", () => ({ runLearningCycle: vi.fn() }));
// Sweep 2026-12-26: a stand-in for the run claim, keyed as the route keys it.
const st = vi.hoisted(() => ({ keys: [] as Array<{ key: string; max: number; companyId: string }>, held: new Set<string>() }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; maxDurationSeconds: number; companyId: string }, run: () => Promise<unknown>) => {
      st.keys.push({ key: a.key, max: a.maxDurationSeconds, companyId: a.companyId });
      if (st.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      st.held.add(a.key);
      try { return await run(); } finally { st.held.delete(a.key); }
    },
  };
});

import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { runLearningCycle } from "@/lib/brain/learn";
import { POST } from "../route";

const setCompany = (id: string | null) =>
  (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(id);
const setCycle = (r: unknown) =>
  (runLearningCycle as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(r);
const req = {} as unknown as Parameters<typeof POST>[0];

beforeEach(() => { vi.clearAllMocks(); st.keys = []; st.held.clear(); });

describe("POST /api/brain/learn", () => {
  it("401 when there is no company context — the cycle is NOT run", async () => {
    setCompany(null);
    expect((await POST(req)).status).toBe(401);
    expect(runLearningCycle).not.toHaveBeenCalled();
  });

  it("200 when the learning cycle succeeds (runs it with the company id)", async () => {
    setCompany("co1");
    setCycle({ ok: true, patternsLearned: 3 });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(runLearningCycle).toHaveBeenCalledWith("co1");
  });

  it("500 when the cycle reports failure (result.ok=false) — no false success", async () => {
    setCompany("co1");
    setCycle({ ok: false, error: "distill failed" });
    expect((await POST(req)).status).toBe(500);
  });

  it("a second press while a cycle is still running gets 409 and runs no second cycle; the claim is per company", async () => {
    setCompany("co1");
    let finish: (v: unknown) => void = () => {};
    (runLearningCycle as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const first = POST(req);
    await vi.waitFor(() => expect(runLearningCycle).toHaveBeenCalledTimes(1));
    const second = await POST(req);
    expect(second.status).toBe(409);
    expect((await second.json()).building).toBe(true);
    expect(runLearningCycle).toHaveBeenCalledTimes(1);
    finish({ ok: true });
    expect((await first).status).toBe(200);
    expect(st.keys.map((k) => k.key)).toEqual(["brain-learn:co1", "brain-learn:co1"]);
    expect(st.keys[0]).toMatchObject({ max: 60, companyId: "co1" });
  });

  it("another company's cycle is not held by this one", async () => {
    setCompany("co1");
    let finish: (v: unknown) => void = () => {};
    (runLearningCycle as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const first = POST(req);
    await vi.waitFor(() => expect(runLearningCycle).toHaveBeenCalledTimes(1));
    setCompany("co2");
    setCycle({ ok: true });
    expect((await POST(req)).status).toBe(200);
    finish({ ok: true });
    await first;
  });
});
