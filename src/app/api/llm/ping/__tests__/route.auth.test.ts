import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// The connection test spends a provider call. It must refuse a caller who is not signed in (2026-12-10 audit).
const call = vi.fn(async () => ({ provider: "deepseek", model: "m", text: "OK", latencyMs: 1, usage: null }));
const auth = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: () => auth() }));
vi.mock("@/lib/llm", () => ({ chooseProvider: () => ({ call }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

import { POST } from "../route";

const req = () => new NextRequest("https://elostate.com/api/llm/ping", { method: "POST" });

describe("POST /api/llm/ping — sign-in required", () => {
  beforeEach(() => {
    call.mockClear();
    auth.mockReset();
  });

  it("refuses a caller who is not signed in, without calling the provider", async () => {
    auth.mockResolvedValue(null);
    const res = await POST(req());
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false });
    expect(call).not.toHaveBeenCalled();
  });

  it("runs the test for a signed-in member", async () => {
    auth.mockResolvedValue({ userId: "u", companyId: "c", role: "member", isAdmin: false });
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, reply: "OK" });
    expect(call).toHaveBeenCalledTimes(1);
  });
});
