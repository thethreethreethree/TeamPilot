import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

/** The agent upload signer: a Care agent only, and only for a conversation in the agent's own company. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = { current: { ok: true, companyId: "co-1" } as { ok: boolean; companyId?: string | null; error?: string; status?: number } };
vi.mock("@/lib/api/careAgentAuth", () => ({ requireCareAgent: vi.fn(async () => auth.current) }));
const convo = { current: null as null | { conversation: { companyId: string } } };
vi.mock("@/lib/data/care", () => ({ fetchAgentConversation: vi.fn(async () => convo.current) }));
const mint = vi.fn(async (_a: unknown) => NextResponse.json({ ok: true }));
vi.mock("@/lib/care/uploadSign", () => ({ mintCareUploadTarget: (a: unknown) => mint(a) }));

import { POST } from "../route";

const ID = "66666666-6666-4666-8666-666666666666";
const call = () => POST(new NextRequest(`http://x/api/care/conversations/${ID}/agent-upload/sign`, { method: "POST" }), { params: Promise.resolve({ id: ID }) });

beforeEach(() => {
  auth.current = { ok: true, companyId: "co-1" };
  convo.current = { conversation: { companyId: "co-1" } };
  mint.mockClear();
});

describe("POST care agent-upload/sign", () => {
  it("refuses someone who is not a Care agent", async () => {
    auth.current = { ok: false, error: "Agent only.", status: 403 };
    expect((await call()).status).toBe(403);
    expect(mint).not.toHaveBeenCalled();
  });
  it("refuses an agent with no company", async () => {
    auth.current = { ok: true, companyId: null };
    expect((await call()).status).toBe(403);
  });
  it("refuses a conversation in another company", async () => {
    convo.current = { conversation: { companyId: "co-2" } };
    expect((await call()).status).toBe(404);
    expect(mint).not.toHaveBeenCalled();
  });
  it("mints under the agent's company as a dashboard upload", async () => {
    expect((await call()).status).toBe(200);
    expect(mint).toHaveBeenCalledWith(expect.objectContaining({ companyId: "co-1", uploadedVia: "agent_dashboard" }));
  });
});
