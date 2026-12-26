import { describe, it, expect, vi } from "vitest";

/**
 * Pre-Zoom audit 2026-12-01: the smart-tracker and objection reads (one AI read each, results unused by the engines) run
 * BESIDE the five engines, not before them — awaited in sequence they added up to a provider timeout each before the
 * rep's coaching started, inside /finalize's 300 s. And the call is announced ready only after both have finished.
 */
const order: string[] = [];
let releaseSide: () => void = () => {};
const sideGate = new Promise<void>((r) => (releaseSide = r));

vi.mock("@/lib/coach/v5/engineTimeout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coach/v5/engineTimeout")>()),
  withEngineTimeout: (p: Promise<unknown>) => p,
}));
vi.mock("@/lib/coach/remote/trackerScan", () => ({ scanSessionTrackers: vi.fn(async () => 0) }));
vi.mock("@/lib/coach/remote/hidePhrases", async (orig) => ({ ...(await orig<object>()), scanCallForHidePhrases: vi.fn(async () => 0) }));
vi.mock("@/lib/coach/remote/smartTrackerScan", () => ({ scanSmartTrackers: vi.fn(async () => { await sideGate; order.push("smart"); return 0; }) }));
vi.mock("@/lib/coach/remote/objectionRead", () => ({ readCallObjections: vi.fn(async () => { await sideGate; order.push("objections"); return 0; }) }));
vi.mock("@/lib/coach/remote/interactionStats", () => ({ storeInteractionStats: vi.fn(async () => null) }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ runFollowThrough: vi.fn(async () => null) }));
vi.mock("@/lib/coach/remote/callBrief", () => ({ runCallBrief: vi.fn(async () => null), runCallBriefOnce: vi.fn(async () => null) }));
vi.mock("@/lib/coach/remote/engage/agents", () => ({ fireCallLinkedOnTranscript: vi.fn(async () => undefined) }));
vi.mock("@/lib/coach/gamification/notify", () => ({ notifyCallReady: vi.fn(async () => { order.push("ready"); }) }));
vi.mock("@/lib/coach/v5/salesDissect", () => ({ runAndStoreDissect: vi.fn(async () => { order.push("engines"); releaseSide(); return null; }) }));
vi.mock("@/lib/coach/v5/salesSummary", () => ({ runAndStoreSummary: vi.fn(async () => null) }));
vi.mock("@/lib/coach/v5/salesPivot", () => ({ runAndStorePivot: vi.fn(async () => null) }));
vi.mock("@/lib/coach/v5/salesMoments", () => ({ runAndStoreMoments: vi.fn(async () => []) }));
vi.mock("@/lib/coach/v5/salesIntel", () => ({ runAndStoreIntel: vi.fn(async () => null) }));
vi.mock("@/lib/api/aiRunClaim", () => ({ aiRunStaleMs: (s: number) => (s + 60) * 1000, claimServerRun: vi.fn(async () => async () => {}) }));

import { generateSessionArtifacts } from "../generateSessionArtifacts";

describe("generateSessionArtifacts — side reads", () => {
  it("the engines start while the smart-tracker and objection reads are still running; ready comes after both", async () => {
    // The side reads wait on a gate only the dissect engine opens: if they were awaited before the engines, this
    // would never finish (the test times out).
    await generateSessionArtifacts({
      companyId: "co1",
      actorId: "rep1",
      sessionId: "sess1",
      session: { clientLabel: "Acme", context: "video", outcome: null, sessionKind: "sales" },
      segments: [{ speaker: "agent", text: "Hi", seq: 0 }] as never,
    });
    expect(order[0]).toBe("engines");
    expect(order.indexOf("ready")).toBeGreaterThan(Math.max(order.indexOf("smart"), order.indexOf("objections")));
    expect(order).toContain("smart");
    expect(order).toContain("objections");
  });
});
