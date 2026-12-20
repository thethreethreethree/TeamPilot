import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const ask = vi.fn();
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: async () => ({ userId: "u1", companyId: "co1", role: "Member", isAdmin: false }) }));
vi.mock("@/lib/claude", () => ({ askCoachTurn: (...a: unknown[]) => ask(...a) }));

import { POST } from "../route";

const req = (body: unknown) =>
  new NextRequest("https://elostate.com/api/coach/remote/practice-ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("practice-ask total prompt ceiling (2026-12-14)", () => {
  beforeEach(() => ask.mockReset());

  it("413 before the model when the whole prompt is over the ceiling", async () => {
    const messages = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "prospect" : "rep", text: "x".repeat(2000) }));
    const res = await POST(req({ messages, question: "How did I do?" }));
    expect(res.status).toBe(413);
    expect(ask).not.toHaveBeenCalled();
  });

  it("a normal practice conversation reaches the model", async () => {
    ask.mockResolvedValue({ text: "Try naming the price earlier.", suppressed: false, provider: "p", model: "m" });
    const messages = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "prospect" : "rep", text: "We can install next week." }));
    const res = await POST(req({ messages, question: "How did I do?" }));
    expect(res.status).toBe(200);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("a rep line as long as the role-play accepts (4000) is not refused (review 2026-12-20)", async () => {
    ask.mockResolvedValue({ text: "Shorter turns help.", suppressed: false, provider: "p", model: "m" });
    const res = await POST(req({ messages: [{ role: "rep", text: "y".repeat(3500) }, { role: "prospect", text: "Okay." }], question: "How did I do?" }));
    expect(res.status).toBe(200);
  });
});
