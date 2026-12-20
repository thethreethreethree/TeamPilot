import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Resolution capture (review 2026-12-17): agent-only, own company only, and a failed capture is an error,
 * never a phantom "captured". The two follow-up stamps are best-effort and must not lose a saved resolution.
 */
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: vi.fn() }));
vi.mock("@/lib/data/care", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  fetchAgentConversation: vi.fn(),
  captureResolution: vi.fn(),
}));

import { POST } from "@/app/api/care/agent/conversations/[id]/resolution/route";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { fetchAgentConversation, captureResolution } from "@/lib/data/care";

const updates: Array<Record<string, unknown>> = [];
let updateError: { message: string } | null = null;
let refuseStatus = false;
const sb = {
  from: () => ({
    update: (patch: Record<string, unknown>) => ({
      eq: () => {
        updates.push(patch);
        const result = { error: updateError, data: updateError || refuseStatus ? [] : [{ id: "c1" }] };
        return { select: async () => result, then: (r: (v: unknown) => void) => r(result) };
      },
    }),
  }),
};

const good = { issueSummary: "Card was declined twice", whatWorked: "Asked them to retry with 3DS on" };
const req = (body: unknown) =>
  new Request("http://x/api/care/agent/conversations/c1/resolution", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const ctx = { params: Promise.resolve({ id: "c1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  updates.length = 0;
  updateError = null;
  refuseStatus = false;
  vi.mocked(requireCareAgent).mockResolvedValue({ ok: true, agentId: "a1", companyId: "co-A", sb } as never);
  vi.mocked(fetchAgentConversation).mockResolvedValue({ conversation: { companyId: "co-A" } } as never);
  vi.mocked(captureResolution).mockResolvedValue({ id: "r1" } as never);
});

describe("POST resolution capture", () => {
  it("passes the auth refusal through and captures nothing", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({ ok: false, status: 401, error: "Not authenticated." } as never);
    expect((await POST(req(good), ctx)).status).toBe(401);
    expect(captureResolution).not.toHaveBeenCalled();
  });

  it("403 for a caller with no company (not an agent)", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({ ok: true, agentId: "a1", companyId: null, sb } as never);
    expect((await POST(req(good), ctx)).status).toBe(403);
    expect(captureResolution).not.toHaveBeenCalled();
  });

  it("400 for a too-short summary", async () => {
    expect((await POST(req({ ...good, issueSummary: "no" }), ctx)).status).toBe(400);
    expect(captureResolution).not.toHaveBeenCalled();
  });

  it("404 for a missing conversation and for another company's, before any write", async () => {
    vi.mocked(fetchAgentConversation).mockResolvedValueOnce(null as never);
    expect((await POST(req(good), ctx)).status).toBe(404);
    vi.mocked(fetchAgentConversation).mockResolvedValueOnce({ conversation: { companyId: "co-B" } } as never);
    expect((await POST(req(good), ctx)).status).toBe(404);
    expect(captureResolution).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it("captures with the caller's company and agent, then stamps category and status", async () => {
    const res = await POST(req({ ...good, category: "billing", alsoMarkResolved: true }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resolution: { id: "r1" }, markedResolved: true });
    expect(captureResolution).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "c1", companyId: "co-A", capturedBy: "a1", category: "billing", precedentResolutionId: null }));
    expect(updates).toEqual([{ resolution_outcome_category: "billing" }, { status: "resolved" }]);
  });

  it("a failed capture is a 500 that says nothing was saved, and skips the stamps", async () => {
    vi.mocked(captureResolution).mockRejectedValue(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req({ ...good, alsoMarkResolved: true }), ctx);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/Nothing was captured/);
    expect(updates).toEqual([]);
    spy.mockRestore();
  });

  it("a failed stamp after a saved capture still answers 200", async () => {
    updateError = { message: "rls" };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req({ ...good, alsoMarkResolved: true }), ctx);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("says when the conversation did not close, instead of answering as if it had (review 2026-12-21)", async () => {
    refuseStatus = true;
    const res = await POST(req({ ...good, alsoMarkResolved: true }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resolution: { id: "r1" }, markedResolved: false });
  });
});
