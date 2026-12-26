import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * claimAiRunStream (sweep 2026-12-26): withAiRunClaim's claim for a streamed run, handed back as a release the route
 * calls in its stream's finally. Same answers as withAiRunClaim; the release gives back this run's own claim once.
 */
vi.mock("server-only", () => ({}));
const claims = vi.hoisted(() => ({
  claimOnce: vi.fn(async (..._a: unknown[]): Promise<"won" | "taken" | "unavailable"> => "won"),
  releaseOnce: vi.fn(async (..._a: unknown[]) => {}),
  releaseStaleOnce: vi.fn(async (..._a: unknown[]) => false),
}));
vi.mock("@/lib/coach/remote/onceClaims", () => claims);
const admin = vi.hoisted(() => ({ tag: "admin" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => admin) }));

import { claimAiRunStream } from "../aiRunStreamClaim";
import { AI_RUN_BUSY, AI_RUN_CANT_START } from "../aiRunClaim";

const args = { key: "briefing:u1:abc", companyId: "co1", maxDurationSeconds: 60, label: "t" };
const claim = { scope: "ai_run", key: "briefing:u1:abc", companyId: "co1" };

beforeEach(() => {
  vi.clearAllMocks();
  claims.claimOnce.mockResolvedValue("won");
  claims.releaseOnce.mockResolvedValue(undefined);
});

describe("claimAiRunStream", () => {
  it("clears a claim older than the time limit plus a minute, claims, and holds it until the release, which runs once", async () => {
    const hold = await claimAiRunStream(args);
    expect(hold).not.toBeInstanceOf(NextResponse);
    expect(claims.releaseStaleOnce).toHaveBeenCalledWith(admin, claim, 120_000);
    expect(claims.claimOnce).toHaveBeenCalledWith(admin, claim);
    expect(claims.releaseOnce).not.toHaveBeenCalled();
    const { release } = hold as { release: () => Promise<void> };
    await release();
    await release();
    expect(claims.releaseOnce).toHaveBeenCalledTimes(1);
    // The same args object goes back, so onceClaims gives back this run's own claim, never another's.
    expect(claims.releaseOnce.mock.calls[0]![1]).toBe(claims.claimOnce.mock.calls[0]![1]);
  });

  it("a run already working: 409 with the busy sentence and building, and nothing to give back", async () => {
    claims.claimOnce.mockResolvedValue("taken");
    const res = (await claimAiRunStream(args)) as NextResponse;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: AI_RUN_BUSY, building: true });
    expect(claims.releaseOnce).not.toHaveBeenCalled();
  });

  it("a claim that cannot be made: 503, refused before paying", async () => {
    claims.claimOnce.mockRejectedValue(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = (await claimAiRunStream(args)) as NextResponse;
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: AI_RUN_CANT_START });
    err.mockRestore();
  });

  it("the claim table not there yet: the run goes ahead, and its release does nothing", async () => {
    claims.claimOnce.mockResolvedValue("unavailable");
    const hold = (await claimAiRunStream(args)) as { release: () => Promise<void> };
    await hold.release();
    expect(claims.releaseOnce).not.toHaveBeenCalled();
  });

  it("a release that fails is logged and never thrown into the stream", async () => {
    claims.releaseOnce.mockRejectedValue(new Error("gone"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const hold = (await claimAiRunStream(args)) as { release: () => Promise<void> };
    await expect(hold.release()).resolves.toBeUndefined();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
