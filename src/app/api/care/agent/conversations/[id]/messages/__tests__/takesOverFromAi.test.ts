import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * An agent reply while the AI is still answering takes the conversation first (review 2026-12-21): the AI used to
 * keep replying under the agent's words. A note leaves the AI alone; losing the race to a colleague sends nothing.
 */
vi.mock("next/server", async (importOriginal) => ({ ...((await importOriginal()) as object), after: vi.fn() }));
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/care/grader", () => ({ gradeCareAgentReply: vi.fn() }));
vi.mock("@/lib/care/email/outbound", () => ({ dispatchOutboundEmailReply: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/data/care", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, fetchAgentConversation: vi.fn(), postAgentMessage: vi.fn(), claimConversation: vi.fn(), captureCoPilotEdit: vi.fn() };
});

import { POST } from "@/app/api/care/agent/conversations/[id]/messages/route";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { fetchAgentConversation, postAgentMessage, claimConversation, ConversationTakenError } from "@/lib/data/care";

const ID = "11111111-1111-4111-8111-111111111111";
const ctx = { params: Promise.resolve({ id: ID }) };
const req = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body) }) as never;
const convo = (aiResponding: boolean, assignedAgentId: string | null = null) =>
  ({ conversation: { companyId: "co-A", aiResponding, assignedAgentId, source: "web_widget" }, messages: [] }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireCareAgent).mockResolvedValue({ ok: true, agentId: "agent-1", companyId: "co-A", isAdmin: false } as never);
  vi.mocked(postAgentMessage).mockResolvedValue({ id: "m1", coPilotReasoning: null } as never);
});

describe("agent reply while the AI is answering", () => {
  it("takes the conversation over before the message is posted", async () => {
    vi.mocked(fetchAgentConversation).mockResolvedValue(convo(true));
    const order: string[] = [];
    vi.mocked(claimConversation).mockImplementation(async () => { order.push("claim"); });
    vi.mocked(postAgentMessage).mockImplementation(async () => { order.push("post"); return { id: "m1", coPilotReasoning: null } as never; });
    const res = await POST(req({ body: "Hi, I can help." }), ctx);
    expect(res.status).toBe(200);
    expect(claimConversation).toHaveBeenCalledWith({ conversationId: ID, agentId: "agent-1", expectedAssignee: null });
    expect(order).toEqual(["claim", "post"]);
  });

  it("a note leaves the AI answering", async () => {
    vi.mocked(fetchAgentConversation).mockResolvedValue(convo(true));
    const res = await POST(req({ body: "internal", isInternalNote: true }), ctx);
    expect(res.status).toBe(200);
    expect(claimConversation).not.toHaveBeenCalled();
  });

  it("a conversation a person already holds is not re-claimed", async () => {
    vi.mocked(fetchAgentConversation).mockResolvedValue(convo(false, "agent-2"));
    await POST(req({ body: "Hello" }), ctx);
    expect(claimConversation).not.toHaveBeenCalled();
  });

  it("losing the race sends nothing and says someone else took it", async () => {
    vi.mocked(fetchAgentConversation).mockResolvedValue(convo(true));
    vi.mocked(claimConversation).mockRejectedValue(new ConversationTakenError());
    const res = await POST(req({ body: "Hi" }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).taken).toBe(true);
    expect(postAgentMessage).not.toHaveBeenCalled();
  });
});
