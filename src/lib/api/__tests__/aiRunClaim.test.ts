import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

vi.mock("server-only", () => ({}));
const claims = vi.hoisted(() => ({
  claimOnce: vi.fn(async (..._a: unknown[]): Promise<"won" | "taken" | "unavailable"> => "won"),
  releaseOnce: vi.fn(async (..._a: unknown[]) => {}),
  releaseStaleOnce: vi.fn(async (..._a: unknown[]) => false),
}));
vi.mock("@/lib/coach/remote/onceClaims", () => claims);
const admin = vi.hoisted(() => ({ tag: "admin" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => admin) }));

import { withAiRunClaim, AI_RUN_BUSY, AI_RUN_CANT_START } from "../aiRunClaim";

const args = { key: "sales_review:s1", companyId: "co1", maxDurationSeconds: 300, label: "t" };
const claim = { scope: "ai_run", key: "sales_review:s1", companyId: "co1" };

beforeEach(() => {
  vi.clearAllMocks();
  claims.claimOnce.mockResolvedValue("won");
});

describe("withAiRunClaim (sweep 2026-12-25)", () => {
  it("clears a claim older than the time limit plus a minute, claims, runs, and gives the claim back", async () => {
    const run = vi.fn(async () => NextResponse.json({ ok: 1 }));
    const res = await withAiRunClaim(args, run);
    expect(res.status).toBe(200);
    expect(claims.releaseStaleOnce).toHaveBeenCalledWith(admin, claim, 360_000);
    expect(claims.claimOnce).toHaveBeenCalledWith(admin, claim);
    expect(run).toHaveBeenCalledTimes(1);
    expect(claims.releaseOnce).toHaveBeenCalledWith(admin, claim);
  });

  it("a run already working: 409 with the sentence, and nothing is paid for or given back", async () => {
    claims.claimOnce.mockResolvedValue("taken");
    const run = vi.fn(async () => NextResponse.json({ ok: 1 }));
    const res = await withAiRunClaim(args, run);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: AI_RUN_BUSY, building: true });
    expect(run).not.toHaveBeenCalled();
    expect(claims.releaseOnce).not.toHaveBeenCalled();
  });

  it("a claim that cannot be made refuses before paying", async () => {
    claims.claimOnce.mockRejectedValue(new Error("db down"));
    const run = vi.fn(async () => NextResponse.json({ ok: 1 }));
    const res = await withAiRunClaim(args, run);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: AI_RUN_CANT_START });
    expect(run).not.toHaveBeenCalled();
  });

  it("before migration 0594 the run goes ahead unclaimed, and there is nothing to give back", async () => {
    claims.claimOnce.mockResolvedValue("unavailable");
    const run = vi.fn(async () => NextResponse.json({ ok: 1 }));
    const res = await withAiRunClaim(args, run);
    expect(res.status).toBe(200);
    expect(run).toHaveBeenCalledTimes(1);
    expect(claims.releaseOnce).not.toHaveBeenCalled();
  });

  it("the claim is given back when the run throws", async () => {
    const run = vi.fn(async (): Promise<NextResponse> => { throw new Error("provider down"); });
    await expect(withAiRunClaim(args, run)).rejects.toThrow("provider down");
    expect(claims.releaseOnce).toHaveBeenCalledWith(admin, claim);
  });

  it("a service-role client that cannot be made refuses before paying", async () => {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(() => { throw new Error("no key"); });
    const run = vi.fn(async () => NextResponse.json({ ok: 1 }));
    const res = await withAiRunClaim(args, run);
    expect(res.status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });
});
