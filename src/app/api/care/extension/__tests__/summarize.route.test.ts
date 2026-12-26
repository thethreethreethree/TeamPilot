import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * Endpoint wiring for the extension's reference tool route (summarize). The unit tests elsewhere cover the gate
 * and entitlement in isolation; this covers that the ROUTE composes them in the right ORDER — the security
 * property being: a rate-limited or unentitled request must be turned away BEFORE any paid compute (the LLM)
 * runs. A regression that reordered these would leak paid results / spend to callers who shouldn't get them.
 */

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
// The run claim (sweep 2026-12-26) passes straight through here; runClaim.sweep26.test.ts drives the real one.
vi.mock("@/lib/api/aiRunClaim", () => ({ withAiRunClaim: async (_a: unknown, run: (c: string) => Promise<unknown>) => run("won") }));
vi.mock("@/lib/api/validate", () => ({ readBody: vi.fn(async () => ({ conversation: "a customer thread" })) }));
vi.mock("@/lib/api/extensionAuth", () => ({ requireEntitledExtensionUser: vi.fn() }));
vi.mock("@/lib/care/config", () => ({ getProductContextForTenant: vi.fn(async () => "PRODUCT CONTEXT") }));
vi.mock("@/lib/claude", () => ({ generateCareReply: vi.fn() }));
// Agent-name lookup falls back to the generic label (deterministic + no network in test).
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => {
    throw new Error("no db in test");
  }),
}));

import { POST } from "@/app/api/care/extension/summarize/route";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireEntitledExtensionUser } from "@/lib/api/extensionAuth";
import { generateCareReply } from "@/lib/claude";

const entitled = {
  ok: true,
  user: { userId: "u", companyId: "c", entitlement: { status: "active", trialDaysLeft: 0, plan: "pro" } },
};
const req = {} as never; // the route passes req only to the (mocked) rateLimit/readBody/gate

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rateLimit).mockReturnValue(null);
});

describe("POST /api/care/extension/summarize — gate ordering", () => {
  it("pre-auth rate limit short-circuits before the auth/entitlement gate", async () => {
    vi.mocked(rateLimit).mockReturnValueOnce(NextResponse.json({ error: "slow down" }, { status: 429 }));
    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(requireEntitledExtensionUser).not.toHaveBeenCalled();
    expect(generateCareReply).not.toHaveBeenCalled();
  });

  it("unentitled tenant (402) is turned away BEFORE the LLM runs", async () => {
    vi.mocked(requireEntitledExtensionUser).mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "locked", entitlement: { status: "locked" } }, { status: 402 }),
    } as never);
    const res = await POST(req);
    expect(res.status).toBe(402);
    expect(generateCareReply).not.toHaveBeenCalled(); // the security property
  });

  it("entitled request returns the engine's summary (trimmed)", async () => {
    vi.mocked(requireEntitledExtensionUser).mockResolvedValue(entitled as never);
    vi.mocked(generateCareReply).mockResolvedValue({ text: "  A crisp summary.  " } as never);
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect((await res.json()).summary).toBe("A crisp summary.");
    expect(generateCareReply).toHaveBeenCalledOnce();
  });

  it("empty summary (successful call, blank text) → 502, never a false-empty 'caught up' (§3.4)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(requireEntitledExtensionUser).mockResolvedValue(entitled as never);
    vi.mocked(generateCareReply).mockResolvedValue({ text: "   " } as never);
    const res = await POST(req);
    expect(res.status).toBe(502);
    expect((await res.json()).summary).toBeUndefined();
    spy.mockRestore();
  });

  it("passes a WHO-IS-WHO agent anchor to the model (role-attribution fix, founder 2026-07-24)", async () => {
    vi.mocked(requireEntitledExtensionUser).mockResolvedValue(entitled as never);
    vi.mocked(generateCareReply).mockResolvedValue({ text: "summary" } as never);
    await POST(req);
    const arg = vi.mocked(generateCareReply).mock.calls[0]![0] as { systemPrompt: string };
    // A summary that swaps who-said-what is wrong; the anchor must tell the model which side is the agent.
    expect(arg.systemPrompt).toContain("WHO IS WHO");
    expect(arg.systemPrompt).toContain("do not swap the roles");
  });

  it("engine failure → 502 (handled, not a crash)", async () => {
    vi.mocked(requireEntitledExtensionUser).mockResolvedValue(entitled as never);
    vi.mocked(generateCareReply).mockRejectedValue(new Error("llm unavailable"));
    const res = await POST(req);
    expect(res.status).toBe(502);
  });

  // A rate-limit LlmError maps to 429 (client backs off), matching the other
  // tool routes; a non-rate-limit LlmError is a 502.
  it("LlmError kind=rate_limit → 429; other kinds → 502", async () => {
    const { LlmError } = await import("@/lib/llm/errors");
    vi.mocked(requireEntitledExtensionUser).mockResolvedValue(entitled as never);

    vi.mocked(generateCareReply).mockRejectedValueOnce(
      new LlmError({ kind: "rate_limit", message: "slow down", provider: "anthropic" })
    );
    expect((await POST(req)).status).toBe(429);

    vi.mocked(generateCareReply).mockRejectedValueOnce(
      new LlmError({ kind: "server", message: "boom", provider: "anthropic" })
    );
    expect((await POST(req)).status).toBe(502);
  });
});
