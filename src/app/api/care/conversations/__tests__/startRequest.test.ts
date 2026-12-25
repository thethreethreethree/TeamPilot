import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0592: a start whose answer was lost left an empty conversation behind, routed to an agent and counted against the
 * quota, and the widget's next press made another. A retry carries the same id and gets the first conversation back.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
const data = vi.hoisted(() => ({
  find: vi.fn(),
  create: vi.fn(),
  route: vi.fn(async () => ({ assignedAgentId: null, routingMethod: "unrouted" })),
}));
vi.mock("@/lib/data/care", () => ({
  countCareConversationsThisMonth: vi.fn(async () => 0),
  createCareConversation: data.create,
  findCareConversationByStartRequest: data.find,
  routeNewConversation: data.route,
}));
const afters = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, after: (fn: () => unknown) => afters.push(fn) };
});

import { POST } from "@/app/api/care/conversations/route";

const req = (body: unknown) => ({ headers: { get: () => null }, json: async () => body, nextUrl: { origin: "https://elostate.com" } }) as never;
const conv = { id: "c1", sessionToken: "t1" };
const ID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";

beforeEach(() => {
  vi.clearAllMocks();
  afters.length = 0;
});

describe("POST /api/care/conversations with a start id", () => {
  it("a retry with the id of a start that was made gets that conversation, with no second one and no second routing", async () => {
    data.find.mockResolvedValueOnce(conv);
    const res = await POST(req({ requestId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ conversationId: "c1", sessionToken: "t1" });
    expect(data.create).not.toHaveBeenCalled();
    expect(afters).toHaveLength(0);
  });

  it("a new id makes the conversation with it, and routes it", async () => {
    data.find.mockResolvedValueOnce(null);
    data.create.mockResolvedValueOnce(conv);
    const res = await POST(req({ requestId: ID }));
    expect(res.status).toBe(200);
    expect(data.create).toHaveBeenCalledWith(expect.objectContaining({ startRequestId: ID }));
    expect(afters).toHaveLength(1);
  });

  it("a start that raced another with the same id answers with that one and does not route it again", async () => {
    data.find.mockResolvedValueOnce(null);
    data.create.mockResolvedValueOnce({ ...conv, replayed: true });
    const res = await POST(req({ requestId: ID }));
    expect(res.status).toBe(200);
    expect(afters).toHaveLength(0);
  });

  it("when the lookup fails, nothing is made and the widget is told to try again", async () => {
    data.find.mockResolvedValueOnce("failed");
    const res = await POST(req({ requestId: ID }));
    expect(res.status).toBe(503);
    expect(data.create).not.toHaveBeenCalled();
  });

  it("an id of the wrong shape is refused; no id works as before", async () => {
    expect((await POST(req({ requestId: "a b" }))).status).toBe(400);
    data.create.mockResolvedValueOnce(conv);
    const res = await POST(req({}));
    expect(res.status).toBe(200);
    expect(data.find).not.toHaveBeenCalled();
    expect(data.create).toHaveBeenCalledWith(expect.objectContaining({ startRequestId: undefined }));
  });
});
