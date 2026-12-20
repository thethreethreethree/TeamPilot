import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const touch = vi.fn();
const byToken = vi.fn();
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/care/config", () => ({
  resolveCareTenantByEmbedToken: vi.fn(async () => ({ ok: true, companyId: "co1" })),
}));
vi.mock("@/lib/data/care", () => ({
  touchVisitorPresence: (a: unknown) => touch(a),
  getCareConversationByToken: (t: string) => byToken(t),
}));

import { POST } from "../route";
import { resolveCareTenantByEmbedToken } from "@/lib/care/config";

const CONV = "11111111-1111-4111-8111-111111111111";
function req(headers: Record<string, string> = {}) {
  return new NextRequest("https://elostate.com/api/care/widget/presence", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ token: "tok", visitorId: "v1", page: "/p", conversationId: CONV }),
  });
}
const linked = () => (touch.mock.calls.at(0)![0] as { conversationId: string | null }).conversationId;

describe("widget presence links a chat only with its session token", () => {
  beforeEach(() => {
    touch.mockReset();
    byToken.mockReset();
  });

  it("links the chat when the session token resolves to that chat in this tenant", async () => {
    byToken.mockResolvedValue({ id: CONV, companyId: "co1" });
    const res = await POST(req({ "x-care-session": "s1" }));
    expect(res.status).toBe(200);
    expect(linked()).toBe(CONV);
  });

  it("a heartbeat is not logged as a widget load (review 2026-12-21)", async () => {
    await POST(req());
    expect(vi.mocked(resolveCareTenantByEmbedToken).mock.calls.at(-1)![0]).toMatchObject({ logSuccess: false });
  });

  it("records the visitor without a link when no session token is sent", async () => {
    await POST(req());
    expect(byToken).not.toHaveBeenCalled();
    expect(linked()).toBeNull();
  });

  it("refuses a chat from another tenant", async () => {
    byToken.mockResolvedValue({ id: CONV, companyId: "co2" });
    await POST(req({ "x-care-session": "s1" }));
    expect(linked()).toBeNull();
  });

  it("refuses a token that belongs to a different chat", async () => {
    byToken.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222", companyId: "co1" });
    await POST(req({ "x-care-session": "s1" }));
    expect(linked()).toBeNull();
  });

  it("still records the visitor when the lookup fails", async () => {
    byToken.mockRejectedValue(new Error("db down"));
    const res = await POST(req({ "x-care-session": "s1" }));
    expect(res.status).toBe(200);
    expect(linked()).toBeNull();
  });
});
