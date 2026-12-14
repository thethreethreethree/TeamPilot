import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/chat/similar (review 2026-12-14). Pins:
 *   · it branches on the suppressed verdict runBrainCall returns (CLAUDE.md §2.2), not on empty text: a call that ran and
 *     came back empty is a provider failure (502), never explained as the control window;
 *   · the catalog the client sends is bounded before any paid call (413).
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }),
}));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => "co1" }));
const brain = vi.hoisted(() => ({ result: { text: "", suppressed: false, provider: "p", model: "m" } as Record<string, unknown>, calls: 0 }));
vi.mock("@/lib/brain", () => ({
  runBrainCall: async () => {
    brain.calls++;
    return brain.result;
  },
}));

import { POST } from "../route";

const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];
const BODY = { newTopic: { title: "Late deliveries again" }, candidates: [{ id: "t1", title: "Late deliveries" }] };

beforeEach(() => {
  brain.calls = 0;
});

describe("POST /api/chat/similar", () => {
  it("suppressed verdict → the control-window answer", async () => {
    brain.result = { text: "", suppressed: true, provider: "(suppressed)", model: "(suppressed)" };
    const res = await POST(req(BODY));
    expect(res.status).toBe(200);
    expect((await res.json()).suppressed).toBe(true);
  });

  it("a call that ran and returned nothing → 502, not the control window", async () => {
    brain.result = { text: "  ", suppressed: false, provider: "p", model: "m" };
    const res = await POST(req(BODY));
    expect(res.status).toBe(502);
    expect((await res.json()).suppressed).toBeUndefined();
  });

  it("matches are kept only for catalog ids at the threshold", async () => {
    brain.result = {
      text: JSON.stringify({ matches: [{ id: "t1", similarity: 0.9, reason: "same" }, { id: "zz", similarity: 0.95, reason: "made up" }] }),
      suppressed: false,
      provider: "p",
      model: "m",
    };
    const j = await (await POST(req(BODY))).json();
    expect(j.matches.map((m: { id: string }) => m.id)).toEqual(["t1"]);
  });

  it("an oversized catalog → 413 before any AI call", async () => {
    const big = { newTopic: { title: "Late deliveries again" }, candidates: [{ id: "t1", title: "x", description: "y".repeat(120_000) }] };
    const res = await POST(req(big));
    expect(res.status).toBe(413);
    expect(brain.calls).toBe(0);
  });
});
