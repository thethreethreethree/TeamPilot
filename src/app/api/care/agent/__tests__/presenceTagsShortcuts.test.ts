import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Agent presence, tags and shortcuts (review 2026-12-17). Presence: only the agent sets their own status unless an
 * admin; capacity and channels are admin-only. Tags and shortcuts take the company from the session, never the body.
 */
vi.mock("next/server", async (importOriginal) => ({ ...((await importOriginal()) as Record<string, unknown>), after: vi.fn() }));
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: vi.fn() }));
vi.mock("@/lib/data/care", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  fetchAgentPresence: vi.fn(),
  fetchTeamPresence: vi.fn(),
  setAgentStatus: vi.fn(),
  setAgentRoutingSettings: vi.fn(),
  touchAgentHeartbeat: vi.fn(),
  createTag: vi.fn(),
  listTags: vi.fn(),
  createCannedResponse: vi.fn(),
  listCannedResponses: vi.fn(),
}));

import { PUT as presencePUT, GET as presenceGET } from "@/app/api/care/agent/presence/route";
import { POST as tagPOST } from "@/app/api/care/agent/tags/route";
import { POST as shortcutPOST } from "@/app/api/care/agent/shortcuts/route";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { fetchAgentPresence, fetchTeamPresence, setAgentStatus, setAgentRoutingSettings, createTag, createCannedResponse } from "@/lib/data/care";

const OTHER = "11111111-1111-4111-8111-111111111111";
const req = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const as = (isAdmin: boolean, companyId: string | null = "co-A") =>
  vi.mocked(requireCareAgent).mockResolvedValue({ ok: true, agentId: "a1", companyId, isAdmin } as never);

beforeEach(() => {
  vi.clearAllMocks();
  as(false);
  vi.mocked(fetchAgentPresence).mockResolvedValue({ agentId: "a1" } as never);
});

describe("presence", () => {
  it("an agent sets their own status", async () => {
    expect((await presencePUT(req({ status: "away" }))).status).toBe(200);
    expect(setAgentStatus).toHaveBeenCalledWith({ agentId: "a1", status: "away" });
  });

  it("an agent cannot set another agent's status, capacity or channels", async () => {
    expect((await presencePUT(req({ status: "offline", agentId: OTHER }))).status).toBe(403);
    expect((await presencePUT(req({ maxConcurrent: 9 }))).status).toBe(403);
    expect((await presencePUT(req({ channels: ["chat"] }))).status).toBe(403);
    expect(setAgentStatus).not.toHaveBeenCalled();
    expect(setAgentRoutingSettings).not.toHaveBeenCalled();
  });

  it("an admin sets another agent's status and capacity", async () => {
    as(true);
    expect((await presencePUT(req({ status: "offline", maxConcurrent: 3, agentId: OTHER }))).status).toBe(200);
    expect(setAgentStatus).toHaveBeenCalledWith({ agentId: OTHER, status: "offline" });
    expect(setAgentRoutingSettings).toHaveBeenCalledWith({ agentId: OTHER, maxConcurrent: 3, channels: undefined });
  });

  it("a refused write is a 500, not a silent ok", async () => {
    vi.mocked(setAgentStatus).mockRejectedValue(new Error("0 rows"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await presencePUT(req({ status: "away" }))).status).toBe(500);
    spy.mockRestore();
  });

  it("an unknown status is refused before any write", async () => {
    expect((await presencePUT(req({ status: "busy" }))).status).toBe(400);
    expect(setAgentStatus).not.toHaveBeenCalled();
  });

  it("only an admin's read includes the team", async () => {
    expect(await (await presenceGET()).json()).toEqual({ self: { agentId: "a1" } });
    expect(fetchTeamPresence).not.toHaveBeenCalled();
    as(true);
    vi.mocked(fetchTeamPresence).mockResolvedValue([] as never);
    expect(await (await presenceGET()).json()).toEqual({ self: { agentId: "a1" }, team: [] });
  });
});

describe("tags and shortcuts", () => {
  it("403 with no company, before any write", async () => {
    as(false, null);
    expect((await tagPOST(req({ name: "vip", color: "red" }))).status).toBe(403);
    expect((await shortcutPOST(req({ shortcut: "hi", title: "Hello", body: "Hello there" }))).status).toBe(403);
    expect(createTag).not.toHaveBeenCalled();
    expect(createCannedResponse).not.toHaveBeenCalled();
  });

  it("the company comes from the session even if the body names another", async () => {
    vi.mocked(createTag).mockResolvedValue({ id: "t1" } as never);
    vi.mocked(createCannedResponse).mockResolvedValue({ id: "s1" } as never);
    await tagPOST(req({ name: "vip", color: "red", companyId: "co-B" }));
    await shortcutPOST(req({ shortcut: "hi", title: "Hello", body: "Hello there", companyId: "co-B" }));
    expect(createTag).toHaveBeenCalledWith({ name: "vip", color: "red", companyId: "co-A" });
    expect(createCannedResponse).toHaveBeenCalledWith(expect.objectContaining({ companyId: "co-A", createdBy: "a1" }));
  });

  it("a failed create is a 500", async () => {
    vi.mocked(createTag).mockResolvedValue(null as never);
    vi.mocked(createCannedResponse).mockResolvedValue(null as never);
    expect((await tagPOST(req({ name: "vip", color: "red" }))).status).toBe(500);
    expect((await shortcutPOST(req({ shortcut: "hi", title: "Hello", body: "Hello there" }))).status).toBe(500);
  });

  it("a shortcut name already in use is a 409 that says so", async () => {
    vi.mocked(createCannedResponse).mockResolvedValue("duplicate" as never);
    const res = await shortcutPOST(req({ shortcut: "hi", title: "Hello", body: "Hello there" }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already in use/);
  });
});
