import { describe, it, expect, vi, beforeEach } from "vitest";

/** POST /api/care/tts speaks only a reply the conversation's AI actually gave (outside C.A.R.E review 2026-12-14). */
const st = vi.hoisted(() => ({ aiSaid: [] as string[], eqs: [] as Array<[string, unknown]>, active: true }));
vi.mock("@/lib/care/config", () => ({ getCareTenantConfigByCompanyId: vi.fn(async () => ({ active: st.active })) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/data/care", () => ({ getCareConversationByToken: vi.fn(async (t: string) => (t === "tok" ? { id: "conv1", companyId: "co1" } : null)) }));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ synthesizeSpeechStream: vi.fn(async () => new ReadableStream()) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      const filters: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([c, v]), (filters[c] = v), q);
      q.limit = async () => ({ data: t === "support_messages" && filters.author_type === "ai" && st.aiSaid.includes(String(filters.body)) ? [{ id: "m1" }] : [], error: null });
      q.maybeSingle = async () => ({ data: null, error: null });
      return q;
    },
  }),
}));

import { POST } from "../route";
import { synthesizeSpeechStream } from "@/lib/care/voice/elevenlabs";

const req = (text: string, token = "tok") =>
  new Request("http://x/api/care/tts", { method: "POST", headers: { "content-type": "application/json", "x-care-session": token }, body: JSON.stringify({ text }) }) as never;

beforeEach(() => {
  st.aiSaid = ["Your order ships Monday."];
  st.eqs = [];
  st.active = true;
  vi.mocked(synthesizeSpeechStream).mockClear();
});

describe("POST /api/care/tts", () => {
  it("speaks an AI reply from this conversation", async () => {
    expect((await POST(req("Your order ships Monday."))).status).toBe(200);
    expect(synthesizeSpeechStream).toHaveBeenCalledTimes(1);
    expect(st.eqs).toContainEqual(["conversation_id", "conv1"]);
  });
  it("refuses any other text — no free voice service — and never calls the voice provider", async () => {
    expect((await POST(req("Read my whole audiobook chapter please"))).status).toBe(400);
    expect(synthesizeSpeechStream).not.toHaveBeenCalled();
  });
  it("a paused tenant buys no more voice: 410, the voice provider is never called (review 2026-12-14)", async () => {
    st.active = false;
    const r = await POST(req("Your order ships Monday."));
    expect(r.status).toBe(410);
    expect((await r.json()).reason).toBe("tenant_inactive");
    expect(synthesizeSpeechStream).not.toHaveBeenCalled();
  });
  it("401 without a session, 404 for an unknown one", async () => {
    expect((await POST(new Request("http://x/api/care/tts", { method: "POST", body: "{}" }) as never)).status).toBe(401);
    expect((await POST(req("x", "nope"))).status).toBe(404);
  });
});
