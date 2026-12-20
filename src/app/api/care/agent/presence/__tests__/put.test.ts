import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Presence PUT (review 2026-12-21): every permission is checked before anything is written, and a change that landed
 * is not reported as failed because its read-back failed.
 */
vi.mock("next/server", async (importOriginal) => ({ ...((await importOriginal()) as object), after: vi.fn() }));
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: vi.fn() }));
vi.mock("@/lib/data/care", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  setAgentStatus: vi.fn(async () => undefined),
  setAgentRoutingSettings: vi.fn(async () => undefined),
  fetchAgentPresence: vi.fn(async () => ({ status: "away", currentLoad: 0, maxConcurrent: 3 })),
}));

import { PUT } from "@/app/api/care/agent/presence/route";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { setAgentStatus, fetchAgentPresence } from "@/lib/data/care";

const req = (body: unknown) => new Request("http://x", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireCareAgent).mockResolvedValue({ ok: true, agentId: "a1", companyId: "co1", isAdmin: false } as never);
});

describe("PUT agent presence", () => {
  it("a non-admin sending capacity with a status is refused before the status is written", async () => {
    const res = await PUT(req({ status: "away", maxConcurrent: 9 }));
    expect(res.status).toBe(403);
    expect(setAgentStatus).not.toHaveBeenCalled();
  });
  it("a failed read-back after a saved status still answers ok", async () => {
    vi.mocked(fetchAgentPresence).mockRejectedValueOnce(new Error("read failed"));
    const res = await PUT(req({ status: "away" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, self: null });
    expect(setAgentStatus).toHaveBeenCalledOnce();
  });
});
