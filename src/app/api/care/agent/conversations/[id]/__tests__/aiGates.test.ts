import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The two paid AI helpers on a conversation (review 2026-12-17): co-pilot and the coach follow-up. Each must refuse
 * a bad id, a signed-out caller and another company's conversation BEFORE the model is called, so a forged id
 * neither reads a peer tenant's thread nor spends money.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: vi.fn() }));
vi.mock("@/lib/care/knowledgeDocs", () => ({ getAgentGroundingForCompany: vi.fn() }));
vi.mock("@/lib/claude", () => ({ generateCareReply: vi.fn(), followUpCoachV5: vi.fn() }));
vi.mock("@/lib/data/care", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  fetchAgentConversation: vi.fn(),
  fetchEnrichedConversation: vi.fn(),
  findSimilarResolutions: vi.fn(),
}));

import { POST as copilot } from "@/app/api/care/agent/conversations/[id]/co-pilot/route";
import { POST as followup } from "@/app/api/care/agent/conversations/[id]/ask-coach/followup/route";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { fetchAgentConversation, fetchEnrichedConversation } from "@/lib/data/care";
import { getAgentGroundingForCompany } from "@/lib/care/knowledgeDocs";
import { generateCareReply, followUpCoachV5 } from "@/lib/claude";

const ID = "22222222-2222-4222-8222-222222222222";
const req = (body: unknown = {}) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never;
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const fu = { draft: "Thanks, I have fixed it", priorTurns: [], userQuestion: "Is this clear?" };
const conv = (companyId: string, messages: unknown[] = [{ authorType: "customer", body: "Help", isInternalNote: false }]) => ({ conversation: { companyId }, messages });

const noModel = () => {
  expect(generateCareReply).not.toHaveBeenCalled();
  expect(followUpCoachV5).not.toHaveBeenCalled();
  expect(getAgentGroundingForCompany).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireCareAgent).mockResolvedValue({ ok: true, agentId: "a1", companyId: "co-A", isAdmin: false } as never);
  vi.mocked(fetchEnrichedConversation).mockResolvedValue({ companyId: "co-B" } as never);
  vi.mocked(fetchAgentConversation).mockResolvedValue(conv("co-B") as never);
});

describe.each([
  ["co-pilot", (id?: string) => copilot(req(), ctx(id))],
  ["coach follow-up", (id?: string) => followup(req(fu), ctx(id))],
])("%s", (_name, call) => {
  it("404 for an id that is not a uuid, before auth or any read", async () => {
    expect((await call("not-a-uuid")).status).toBe(404);
    expect(requireCareAgent).not.toHaveBeenCalled();
    noModel();
  });

  it("passes the auth refusal through", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({ ok: false, status: 401, error: "Not authenticated." } as never);
    expect((await call()).status).toBe(401);
    expect(fetchAgentConversation).not.toHaveBeenCalled();
    noModel();
  });

  it("404 for another company's conversation, with no model call", async () => {
    expect((await call()).status).toBe(404);
    noModel();
  });

  it("404 for a caller with no company, with no model call", async () => {
    vi.mocked(requireCareAgent).mockResolvedValue({ ok: true, agentId: "a1", companyId: null, isAdmin: false } as never);
    expect((await call()).status).toBe(404);
    noModel();
  });

  it("404 for a missing conversation", async () => {
    vi.mocked(fetchAgentConversation).mockResolvedValue(null as never);
    expect((await call()).status).toBe(404);
    noModel();
  });
});

describe("coach follow-up input", () => {
  it("400 for an empty question, before any read", async () => {
    expect((await followup(req({ ...fu, userQuestion: "" }), ctx())).status).toBe(400);
    expect(fetchAgentConversation).not.toHaveBeenCalled();
  });

  it("400 when the thread has no customer message, with no model call", async () => {
    vi.mocked(fetchAgentConversation).mockResolvedValue(conv("co-A", [{ authorType: "agent", body: "Hi", isInternalNote: false }]) as never);
    expect((await followup(req(fu), ctx())).status).toBe(400);
    noModel();
  });
});
