import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

/**
 * The PUBLIC widget upload signer: a visitor's session token must belong to THIS conversation, a closed conversation
 * takes no files, and the target is minted under the conversation's own company — never one from the request.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const conv = { current: null as null | { id: string; status: string; companyId: string } };
vi.mock("@/lib/data/care", () => ({ getCareConversationByToken: vi.fn(async () => conv.current) }));
const mint = vi.fn(async (_a: unknown) => NextResponse.json({ ok: true }));
vi.mock("@/lib/care/uploadSign", () => ({ mintCareUploadTarget: (a: unknown) => mint(a) }));

import { POST } from "../route";

const ID = "44444444-4444-4444-8444-444444444444";
const call = (id: string, token?: string) =>
  POST(new NextRequest(`http://x/api/care/conversations/${id}/upload/sign`, { method: "POST", headers: token ? { "x-care-session": token } : {} }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  conv.current = { id: ID, status: "open", companyId: "co-1" };
  mint.mockClear();
});

describe("POST care upload/sign (visitor)", () => {
  it("refuses a request with no session token", async () => {
    expect((await call(ID)).status).toBe(401);
    expect(mint).not.toHaveBeenCalled();
  });
  it("refuses a token that belongs to another conversation", async () => {
    conv.current = { id: "55555555-5555-4555-8555-555555555555", status: "open", companyId: "co-1" };
    expect((await call(ID, "t")).status).toBe(404);
    expect(mint).not.toHaveBeenCalled();
  });
  it("refuses an unknown token", async () => {
    conv.current = null;
    expect((await call(ID, "t")).status).toBe(404);
  });
  it("refuses a closed conversation", async () => {
    conv.current = { id: ID, status: "closed", companyId: "co-1" };
    expect((await call(ID, "t")).status).toBe(410);
    expect(mint).not.toHaveBeenCalled();
  });
  it("mints under the conversation's company as a widget upload", async () => {
    expect((await call(ID, "t")).status).toBe(200);
    expect(mint).toHaveBeenCalledWith(expect.objectContaining({ companyId: "co-1", uploadedVia: "customer_widget" }));
  });
});
