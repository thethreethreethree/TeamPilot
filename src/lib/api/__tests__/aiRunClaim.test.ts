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

import { withAiRunClaim, claimServerRun, aiRunStaleMs, AI_RUN_BUSY, AI_RUN_CANT_START } from "../aiRunClaim";
import { claimStaleMs } from "@/lib/http/lostAnswer";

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
    // The same args object is given back, so onceClaims releases this run's own claim, never another's (review round 43).
    expect(claims.releaseOnce.mock.calls[0]![1]).toBe(claims.claimOnce.mock.calls[0]![1]);
  });

  // Review round 43: true after a reload or from another tab, and it never invites a second paid press.
  it("the busy sentence says the run is still going and to check, not to try again", () => {
    expect(AI_RUN_BUSY).toBe("This is still being worked on. Check again in a minute.");
    expect(aiRunStaleMs(60)).toBe(120_000);
  });
  // Review round 47: a screen holds a 504'd run until the server clears its claim, so the two windows are one.
  it("the server's stale window is the one the screens wait out after a 504", () => {
    for (const s of [30, 60, 90, 120, 300]) expect(aiRunStaleMs(s)).toBe(claimStaleMs(s));
  });

  // Review round 45: a 60 s press route clearing a claim the server's 300 s post-call run still holds paid twice.
  it("a key a longer run also holds is cleared only after that run's window, never the shorter route's", async () => {
    const run = vi.fn(async () => NextResponse.json({ ok: 1 }));
    await withAiRunClaim({ ...args, maxDurationSeconds: 60, holderMaxSeconds: 300 }, run);
    expect(claims.releaseStaleOnce).toHaveBeenCalledWith(admin, claim, 360_000);
    claims.releaseStaleOnce.mockClear();
    await withAiRunClaim({ ...args, maxDurationSeconds: 60 }, run);
    expect(claims.releaseStaleOnce).toHaveBeenCalledWith(admin, claim, 120_000);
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

/** Review round 43: a run the server starts takes the same claim, and is skipped (not failed) when a press holds it. */
describe("claimServerRun", () => {
  const sargs = { key: "sales_dissect:s1", companyId: "co1", staleMs: 120_000, label: "t" };
  const sclaim = { scope: "ai_run", key: "sales_dissect:s1", companyId: "co1" };
  it("won: clears a stale claim with the given window, claims, and its release gives back the same claim", async () => {
    const release = await claimServerRun(sargs);
    expect(claims.releaseStaleOnce).toHaveBeenCalledWith(admin, sclaim, 120_000);
    expect(release).toBeTypeOf("function");
    expect(claims.releaseOnce).not.toHaveBeenCalled();
    await release!();
    expect(claims.releaseOnce).toHaveBeenCalledWith(admin, sclaim);
    expect(claims.releaseOnce.mock.calls[0]![1]).toBe(claims.claimOnce.mock.calls[0]![1]);
  });
  it("taken: null, so the run is skipped", async () => {
    claims.claimOnce.mockResolvedValue("taken");
    expect(await claimServerRun(sargs)).toBeNull();
  });
  it("a claim that cannot be made: runs without one, so the call still gets its review", async () => {
    claims.claimOnce.mockRejectedValue(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const release = await claimServerRun(sargs);
    expect(release).toBeTypeOf("function");
    await release!();
    expect(claims.releaseOnce).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
  it("unavailable: runs, and its release gives nothing back", async () => {
    claims.claimOnce.mockResolvedValue("unavailable");
    const release = await claimServerRun(sargs);
    await release!();
    expect(claims.releaseOnce).not.toHaveBeenCalled();
  });
  it("a release that throws is logged, never thrown into the run", async () => {
    claims.releaseOnce.mockRejectedValueOnce(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const release = await claimServerRun(sargs);
    await expect(release!()).resolves.toBeUndefined();
    err.mockRestore();
  });
});
