import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * claimRunPastAnswer (sweep 2026-12-26): the run claim for a paid run that goes on after the answer. Pinned: taken → the
 * 409 building answer; a claim that throws → the 503 answer, nothing run; unavailable → a release that does nothing;
 * won → a release that gives back this run's own claim, and only when called.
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

import { claimRunPastAnswer } from "../claimRunPastAnswer";
import { AI_RUN_BUSY, AI_RUN_CANT_START } from "../aiRunClaim";

const args = { key: "objections_recent:co1", companyId: "co1", maxDurationSeconds: 300, label: "t" };
const claim = { scope: "ai_run", key: "objections_recent:co1", companyId: "co1" };

beforeEach(() => {
  vi.clearAllMocks();
  claims.claimOnce.mockResolvedValue("won");
});

describe("claimRunPastAnswer", () => {
  it("won: clears a claim older than the time limit plus a minute, claims, and gives it back only on release", async () => {
    const held = await claimRunPastAnswer(args);
    expect(held).not.toBeInstanceOf(NextResponse);
    expect(claims.releaseStaleOnce).toHaveBeenCalledWith(admin, claim, 360_000);
    expect(claims.releaseOnce).not.toHaveBeenCalled();
    await (held as { release: () => Promise<void> }).release();
    expect(claims.releaseOnce).toHaveBeenCalledWith(admin, claim);
    expect(claims.releaseOnce.mock.calls[0]![1]).toBe(claims.claimOnce.mock.calls[0]![1]);
  });
  it("taken: the 409 building answer", async () => {
    claims.claimOnce.mockResolvedValue("taken");
    const res = (await claimRunPastAnswer(args)) as NextResponse;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: AI_RUN_BUSY, building: true });
  });
  it("a claim that throws: the 503 answer, refused before paying", async () => {
    claims.claimOnce.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = (await claimRunPastAnswer(args)) as NextResponse;
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: AI_RUN_CANT_START });
  });
  it("unavailable: runs unclaimed, and its release gives nothing back", async () => {
    claims.claimOnce.mockResolvedValue("unavailable");
    const held = await claimRunPastAnswer(args);
    await (held as { release: () => Promise<void> }).release();
    expect(claims.releaseOnce).not.toHaveBeenCalled();
  });
  it("a release that fails is logged, never thrown into the run after the answer", async () => {
    claims.releaseOnce.mockRejectedValueOnce(new Error("down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const held = await claimRunPastAnswer(args);
    await expect((held as { release: () => Promise<void> }).release()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
});
