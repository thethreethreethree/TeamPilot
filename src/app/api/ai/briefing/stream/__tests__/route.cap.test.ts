import { describe, it, expect, vi } from "vitest";

/**
 * The streaming briefing puts the whole body into the prompt. The non-streaming route capped it; this one did not
 * (audit 2026-12-15). Pinned: an oversized body is a 413 before any model call.
 */
const brain = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn(async () => ({ userId: "u1", companyId: "co1", role: null, isAdmin: false })) }));
// The run claim (sweep 2026-12-26) is not what this file pins: webRunClaims.route.test.ts covers it.
vi.mock("@/lib/api/aiRunStreamClaim", () => ({ claimAiRunStream: async () => ({ release: async () => {} }) }));
vi.mock("@/lib/brain", () => ({
  runBrainStream: vi.fn(() => {
    brain.calls++;
    return (async function* () {
      return { suppressed: false, gate: {} };
    })();
  }),
}));
import { POST } from "../route";
import { BRIEFING_MAX_PROMPT_CHARS } from "@/lib/briefing/context";

const post = (body: unknown) =>
  POST(new Request("http://x/api/ai/briefing/stream", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }) as never);

describe("briefing stream prompt cap", () => {
  it("refuses a body over the cap with 413 and makes no model call", async () => {
    const res = await post({ tasks: [{ description: "x".repeat(BRIEFING_MAX_PROMPT_CHARS) }] });
    expect(res.status).toBe(413);
    expect(brain.calls).toBe(0);
  });
  it("a body under the cap streams", async () => {
    const res = await post({ tasks: [], signalCount: 0, problemCount: 0, resolutionCount: 0, companyName: "Acme" });
    expect(res.status).toBe(200);
    await res.text();
    expect(brain.calls).toBe(1);
  });
});
