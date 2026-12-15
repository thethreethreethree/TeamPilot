import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn(), supabaseEnabled: true }));
import { requestTopicDecisionSystemResponse } from "../topicDecisions";

afterEach(() => vi.unstubAllGlobals());

describe("requestTopicDecisionSystemResponse", () => {
  it("guidance off (a 200 with suppressed and no row) is a plain error, not a TypeError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ suppressed: true, reason: "control" }), { status: 200 })));
    await expect(requestTopicDecisionSystemResponse("d1")).rejects.toThrow("The System isn't giving guidance on this account right now.");
  });

  it("a stored response missing its suggestion reads with empty parts", async () => {
    const row = { id: "d1", company_id: "co1", topic_id: "t1", phase: "respond", system_response: { engagement: "e" } };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ row }), { status: 200 })));
    const d = await requestTopicDecisionSystemResponse("d1");
    expect(d.systemResponse?.suggestion).toEqual({ action: "", why: "" });
  });
});
