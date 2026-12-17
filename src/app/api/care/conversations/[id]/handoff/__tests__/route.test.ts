import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { handoverTopicsFor } from "@/lib/care/handoverTopics";

/**
 * The PUBLIC handoff card: a visitor's token must belong to this conversation, the concern must be one this business
 * offers, and details are saved under the conversation's own company.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const conv = { current: null as null | { id: string; companyId: string } };
const captured: Array<Record<string, unknown>> = [];
vi.mock("@/lib/data/care", () => ({
  getCareConversationByToken: vi.fn(async () => conv.current),
  captureHandoffDetails: vi.fn(async (a: Record<string, unknown>) => { captured.push(a); return { ok: true }; }),
}));
vi.mock("@/lib/care/config", () => ({ getCareTenantConfigByCompanyId: vi.fn(async () => ({ businessType: "general" })) }));

import { POST } from "../route";

const ID = "77777777-7777-4777-8777-777777777777";
const call = (body: unknown, token: string | null = "t") =>
  POST(new NextRequest(`http://x/api/care/conversations/${ID}/handoff`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(token ? { "x-care-session": token } : {}) } }), { params: Promise.resolve({ id: ID }) });

beforeEach(() => {
  conv.current = { id: ID, companyId: "co-1" };
  captured.length = 0;
});

describe("POST care handoff", () => {
  it("refuses a request with no session token", async () => {
    expect((await call({ name: "A" }, null)).status).toBe(401);
  });
  it("refuses a token for another conversation", async () => {
    conv.current = { id: "88888888-8888-4888-8888-888888888888", companyId: "co-1" };
    expect((await call({ name: "A" })).status).toBe(404);
    expect(captured).toEqual([]);
  });
  it("refuses a concern this business does not offer", async () => {
    expect((await call({ topic: "made-up-topic" })).status).toBe(400);
    expect(captured).toEqual([]);
  });
  it("refuses a malformed email", async () => {
    expect((await call({ email: "not-an-email" })).status).toBe(400);
  });
  it("saves the details under the conversation's company; an empty email is no email", async () => {
    const topic = handoverTopicsFor("general")[0]!.value;
    const res = await call({ name: " Ana ", email: "", topic });
    expect(res.status).toBe(200);
    expect(captured[0]).toMatchObject({ conversationId: ID, companyId: "co-1", name: "Ana", email: null, topic });
  });
});
