import { describe, it, expect, vi, beforeEach } from "vitest";
import { CARE_AI_REPLIES_PER_HOUR } from "@/lib/care/limits";

/**
 * Per-conversation AI ceiling (outside C.A.R.E review 2026-12-14): counted in the database so it holds across server
 * instances. At the ceiling the message is refused BEFORE it's saved and the AI is never called.
 */
const st = vi.hoisted(() => ({ aiCount: 0, capErr: false, eqs: [] as Array<[string, unknown]> }));
vi.mock("@/lib/claude", () => ({ generateCareReply: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = {};
    q.from = () => q;
    q.select = () => q;
    q.eq = (c: string, v: unknown) => (st.eqs.push([c, v]), q);
    q.gte = async () => (st.capErr ? { count: null, error: { message: "timeout" } } : { count: st.aiCount, error: null });
    q.maybeSingle = async () => ({ data: null, error: null });
    return q;
  },
}));
vi.mock("@/lib/data/care", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  getCareConversationByToken: vi.fn(async () => ({ id: "e8b3a7c3-3717-40f8-85a4-0e50a4323344", companyId: "co1", status: "open", aiResponding: true })),
  getCareTenantConfigByCompanyId: vi.fn(async () => null),
  postCustomerMessage: vi.fn(async () => null),
}));

import { POST } from "@/app/api/care/conversations/[id]/messages/route";
import { generateCareReply } from "@/lib/claude";
import { postCustomerMessage } from "@/lib/data/care";

const req = () =>
  new Request("http://x/api/care/conversations/e8b3a7c3-3717-40f8-85a4-0e50a4323344/messages", { method: "POST", headers: { "content-type": "application/json", "x-care-session": "tok" }, body: JSON.stringify({ body: "hello" }) }) as never;
const ctx = { params: Promise.resolve({ id: "e8b3a7c3-3717-40f8-85a4-0e50a4323344" }) } as never;

beforeEach(() => {
  vi.clearAllMocks();
  st.eqs = [];
  st.capErr = false;
});

describe("POST widget message — AI ceiling", () => {
  it("at the ceiling: 429 with a way to reach a person; nothing saved, no AI call; counted for THIS conversation's AI replies", async () => {
    st.aiCount = CARE_AI_REPLIES_PER_HOUR;
    const res = await POST(req(), ctx);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/speak to a person/);
    expect(postCustomerMessage).not.toHaveBeenCalled();
    expect(generateCareReply).not.toHaveBeenCalled();
    expect(st.eqs).toEqual(expect.arrayContaining([["conversation_id", "e8b3a7c3-3717-40f8-85a4-0e50a4323344"], ["author_type", "ai"]]));
  });
  it("under the ceiling: the message goes on to be saved", async () => {
    st.aiCount = CARE_AI_REPLIES_PER_HOUR - 1;
    await POST(req(), ctx);
    expect(postCustomerMessage).toHaveBeenCalled();
  });
  it("a ceiling count that fails is a 503 — nothing saved, no AI call (review 2026-12-14: it used to call the AI anyway)", async () => {
    st.capErr = true;
    const res = await POST(req(), ctx);
    expect(res.status).toBe(503);
    expect(postCustomerMessage).not.toHaveBeenCalled();
    expect(generateCareReply).not.toHaveBeenCalled();
  });
});
