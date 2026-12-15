import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-14: once the customer's message is SAVED, a failed re-read of the thread must not answer 500 —
 * the widget would say "Couldn't send", the customer would resend, and a duplicate (plus a second paid AI reply)
 * would land. The route returns the saved rows flagged partial instead.
 */
const SAVED = { id: "m1", conversationId: "e8b3a7c3-3717-40f8-85a4-0e50a4323344", authorType: "customer", body: "hello", createdAt: "2026-12-14T00:00:00Z" };
vi.mock("@/lib/claude", () => ({ generateCareReply: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["from", "select", "eq", "update", "insert", "is", "neq"]) q[m] = () => q;
    q.gte = async () => ({ count: 0, error: null });
    q.maybeSingle = async () => ({ data: null, error: null });
    (q as { then: unknown }).then = (r: (v: unknown) => void) => r({ data: null, error: null });
    return q;
  },
}));
vi.mock("@/lib/data/care", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  // The AI is not responding (an agent owns the chat), so the route saves and returns without an AI call.
  getCareConversationByToken: vi.fn(async () => ({ id: "e8b3a7c3-3717-40f8-85a4-0e50a4323344", companyId: "co1", status: "open", aiResponding: false })),
  getCareTenantConfigByCompanyId: vi.fn(async () => null),
  postCustomerMessage: vi.fn(async () => SAVED),
  listCareMessagesForCustomer: vi.fn(),
}));

import { POST } from "@/app/api/care/conversations/[id]/messages/route";
import { listCareMessagesForCustomer, postCustomerMessage } from "@/lib/data/care";

const req = () =>
  new Request("http://x/api/care/conversations/e8b3a7c3-3717-40f8-85a4-0e50a4323344/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-care-session": "tok" },
    body: JSON.stringify({ body: "hello" }),
  }) as never;
const ctx = { params: Promise.resolve({ id: "e8b3a7c3-3717-40f8-85a4-0e50a4323344" }) } as never;

beforeEach(() => vi.clearAllMocks());

describe("POST widget message — the thread re-read after save", () => {
  it("a failed re-read answers 200 with the saved message, flagged partial (no 500, no duplicate resend)", async () => {
    vi.mocked(listCareMessagesForCustomer).mockRejectedValue(new Error("connection reset"));
    const res = await POST(req(), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(postCustomerMessage).toHaveBeenCalledOnce();
    expect(body.partial).toBe(true);
    expect(body.messages.map((m: { id: string }) => m.id)).toEqual(["m1"]);
  });
  it("a good re-read returns the full thread, not partial", async () => {
    vi.mocked(listCareMessagesForCustomer).mockResolvedValue([SAVED, { ...SAVED, id: "m0" }] as never);
    const res = await POST(req(), ctx);
    const body = await res.json();
    expect(body.partial).toBe(false);
    expect(body.messages).toHaveLength(2);
  });
});
