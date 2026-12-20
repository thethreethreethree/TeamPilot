import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review 2026-12-21: the AI reply takes seconds. If an agent takes the conversation in that time, the AI's answer
 * must not land under the person who now owns it. The route re-reads ownership after the reply comes back.
 */
const SAVED = { id: "m1", conversationId: "e8b3a7c3-3717-40f8-85a4-0e50a4323344", authorType: "customer", body: "hello", createdAt: "2026-12-21T00:00:00Z" };
const st = vi.hoisted(() => ({ nowAi: true as boolean | null, nowErr: false }));
vi.mock("@/lib/claude", () => ({ generateCareReply: vi.fn(async () => ({ text: "Here is the answer." })) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/care/productContext", async (importOriginal) => ({ ...((await importOriginal()) as object) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = {};
    let table = "";
    for (const m of ["select", "eq", "update", "insert", "is", "neq", "order", "limit", "in"]) q[m] = () => q;
    q.from = (t: string) => ((table = t), q);
    q.gte = async () => ({ count: 0, error: null });
    q.maybeSingle = async () =>
      table !== "support_conversations" ? { data: null, error: null } : st.nowErr ? { data: null, error: { message: "timeout" } } : { data: st.nowAi === null ? null : { ai_responding: st.nowAi }, error: null };
    (q as { then: unknown }).then = (r: (v: unknown) => void) => r({ data: [], error: null });
    return q;
  },
}));
vi.mock("@/lib/data/care", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  getCareConversationByToken: vi.fn(async () => ({ id: "e8b3a7c3-3717-40f8-85a4-0e50a4323344", companyId: "co1", status: "open", aiResponding: true })),
  getCareTenantConfigByCompanyId: vi.fn(async () => null),
  postCustomerMessage: vi.fn(async () => SAVED),
  listCareMessagesForCustomer: vi.fn(async () => [SAVED]),
  getActiveKnowledgeForCompany: vi.fn(async () => null),
  postAiMessage: vi.fn(async () => ({ ...SAVED, id: "ai1", authorType: "ai", body: "Here is the answer." })),
  markConversationHandedOff: vi.fn(async () => undefined),
}));

import { POST } from "@/app/api/care/conversations/[id]/messages/route";
import { postAiMessage } from "@/lib/data/care";

const req = () =>
  new Request("http://x/api/care/conversations/e8b3a7c3-3717-40f8-85a4-0e50a4323344/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-care-session": "tok" },
    body: JSON.stringify({ body: "hello" }),
  }) as never;
const ctx = { params: Promise.resolve({ id: "e8b3a7c3-3717-40f8-85a4-0e50a4323344" }) } as never;

beforeEach(() => {
  vi.clearAllMocks();
  st.nowAi = true;
  st.nowErr = false;
});

describe("POST widget message — an agent took over while the AI was replying", () => {
  it("the AI's answer is not posted, and the widget is told the AI no longer answers", async () => {
    st.nowAi = false;
    const res = await POST(req(), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(postAiMessage).not.toHaveBeenCalled();
    expect(body.aiReplied).toBe(false);
    expect(body.aiResponding).toBe(false);
  });
  it("still the AI's conversation: the answer is posted", async () => {
    const res = await POST(req(), ctx);
    expect((await res.json()).aiReplied).toBe(true);
    expect(postAiMessage).toHaveBeenCalledOnce();
  });
  it("a failed re-read keeps the previous behavior and posts", async () => {
    st.nowErr = true;
    await POST(req(), ctx);
    expect(postAiMessage).toHaveBeenCalledOnce();
  });
});
