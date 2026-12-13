import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const gen = vi.fn();
const companyId = vi.fn();
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } }),
}));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: () => companyId() }));
vi.mock("@/lib/claude", () => ({ generateDailyQuestions: (...a: unknown[]) => gen(...a) }));

import { POST } from "../route";

const req = (body: unknown) =>
  new NextRequest("https://elostate.com/api/ai/briefing", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("ai/briefing refuses before the model when there is no company or too much input (2026-12-14)", () => {
  beforeEach(() => {
    gen.mockReset();
    companyId.mockReset();
  });

  it("403 for a signed-in user with no company (removed), and no model call", async () => {
    companyId.mockResolvedValue(null);
    const res = await POST(req({ tasks: [] }));
    expect(res.status).toBe(403);
    expect(gen).not.toHaveBeenCalled();
  });

  it("413 for an oversized body, and no model call", async () => {
    companyId.mockResolvedValue("co1");
    const res = await POST(req({ blob: "x".repeat(100_001) }));
    expect(res.status).toBe(413);
    expect(gen).not.toHaveBeenCalled();
  });

  it("runs for a member of a company", async () => {
    companyId.mockResolvedValue("co1");
    gen.mockResolvedValue({ suppressed: false, text: '{"todaysQuestions":[]}', provider: "p", model: "m" });
    const res = await POST(req({ tasks: [] }));
    expect(res.status).toBe(200);
    expect(gen.mock.calls.at(0)![1]).toEqual({ companyId: "co1" });
  });
});
