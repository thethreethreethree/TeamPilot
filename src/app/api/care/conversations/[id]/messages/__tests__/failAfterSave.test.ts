import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 2026-12-24 sweep: once the customer's words are saved, a later failure (posting the AI reply, the handoff, the product
 * context) fell to the route's catch-all, which answered 500 "Server error.". Both chat widgets read a sentence as "not
 * sent", put the words back in the box, and the customer sent them twice. After the save the answer carries no
 * sentence, so the widgets read the thread back and find the words kept. Before the save, a failure still says so.
 */
const SAVED = { id: "m1", conversationId: "e8b3a7c3-3717-40f8-85a4-0e50a4323344", authorType: "customer", body: "hello", createdAt: "2026-12-21T00:00:00Z" };
const st = vi.hoisted(() => ({ nowAi: true as boolean | null, nowErr: false, aiThrows: false, saveThrows: false }));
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
  postCustomerMessage: vi.fn(async () => { if (st.saveThrows) throw new Error("db down"); return SAVED; }),
  listCareMessagesForCustomer: vi.fn(async () => [SAVED]),
  getActiveKnowledgeForCompany: vi.fn(async () => null),
  postAiMessage: vi.fn(async () => { if (st.aiThrows) throw new Error("insert failed"); return { ...SAVED, id: "ai1", authorType: "ai", body: "Here is the answer." }; }),
  markConversationHandedOff: vi.fn(async () => undefined),
}));

import { POST } from "@/app/api/care/conversations/[id]/messages/route";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { markConversationHandedOff } from "@/lib/data/care";

const req = () =>
  new Request("http://x/api/care/conversations/e8b3a7c3-3717-40f8-85a4-0e50a4323344/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-care-session": "tok" },
    body: JSON.stringify({ body: "hello" }),
  }) as never;
const ctx = { params: Promise.resolve({ id: "e8b3a7c3-3717-40f8-85a4-0e50a4323344" }) } as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  st.nowAi = true;
  st.nowErr = false;
  st.aiThrows = false;
  st.saveThrows = false;
});

describe("POST widget message — a failure after the words are saved", () => {
  it("answers with no sentence, which the widgets read as may-have-landed", async () => {
    st.aiThrows = true;
    const res = await POST(req(), ctx);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBeUndefined();
    expect(body.saved).toBe(true);
    expect(answerMayHaveLanded(res.status, body)).toBe(true);
  });

  it("hands the thread to the team, so the saved words are not left with no reply", async () => {
    st.aiThrows = true;
    await POST(req(), ctx);
    expect(markConversationHandedOff).toHaveBeenCalledWith("e8b3a7c3-3717-40f8-85a4-0e50a4323344");
  });

  it("a failed hand-off still answers saved", async () => {
    st.aiThrows = true;
    vi.mocked(markConversationHandedOff).mockRejectedValueOnce(new Error("flip failed"));
    const res = await POST(req(), ctx);
    expect(res.status).toBe(500);
    expect((await res.json()).saved).toBe(true);
  });

  it("a failure before the save still says so", async () => {
    st.saveThrows = true;
    const res = await POST(req(), ctx);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Server error.");
    expect(body.saved).toBeUndefined();
    expect(markConversationHandedOff).not.toHaveBeenCalled();
  });

  it("a reply that works answers as before", async () => {
    const res = await POST(req(), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).aiReplied).toBe(true);
  });
});
