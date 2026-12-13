import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/engage/draft (E32, Gong F24.1 AI drafts). Pinned: drafts the current email step from the
 * deal's newest call, as the asker, nothing saved; refuses (no AI call) a step that isn't a due email or a deal with no
 * call; a control-month suppression reads as suppressed; failed reads are 500s, never an empty draft.
 */
const E1 = "11111111-1111-4111-8111-111111111111";
const st = vi.hoisted(() => ({
  enrolment: { id: "11111111-1111-4111-8111-111111111111", prospect_id: "d1" } as unknown,
  items: [] as unknown[],
  links: [{ session_id: "s-old" }, { session_id: "s-new" }] as unknown[],
  linksErr: null as unknown,
  calls: [{ id: "s-new", started_at: "2026-12-05T10:00:00Z" }] as unknown[],
  ask: vi.fn(),
  orders: [] as unknown[][],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/askCoach", () => ({ askCoach: st.ask }));
vi.mock("@/lib/coach/remote/engage/today", () => ({ EngageReadError: class extends Error {}, listEngage: vi.fn(async () => st.items) }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "limit"]) b[m] = () => b;
      b.order = (...a: unknown[]) => (st.orders.push(a), b);
      b.maybeSingle = async () => ({ data: st.enrolment, error: null });
      b.then = (r: (v: unknown) => unknown) => r(table === "remote_prospect_calls" ? { data: st.links, error: st.linksErr } : { data: st.calls, error: null });
      return b;
    },
  }),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (b: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) }));
const item = (o: Record<string, unknown> = {}) => ({
  enrolmentId: E1, prospectId: "d1", contactName: "Dana Smith", contactTitle: "VP", state: "active",
  step: { kind: "email", subject: "Following up, Dana", text: "Hi Dana" }, ...o,
});
beforeEach(() => {
  st.enrolment = { id: E1, prospect_id: "d1" };
  st.items = [item()];
  st.links = [{ session_id: "s-old" }, { session_id: "s-new" }];
  st.linksErr = null;
  st.calls = [{ id: "s-new", started_at: "2026-12-05T10:00:00Z" }];
  st.orders = [];
  st.ask.mockReset();
  st.ask.mockResolvedValue({ ok: true, chatId: null, answer: "Hi Dana,\nThanks for the call [2].", citations: [{ ref: 2 }], suppressed: false });
});

describe("engage draft", () => {
  it("allowed: drafts from the newest call, as the asker, nothing saved; citation marks removed from the text", async () => {
    const r = await post({ enrolmentId: E1 });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.draft).toBe("Hi Dana,\nThanks for the call.");
    expect(j.sessionId).toBe("s-new");
    expect(st.orders).toContainEqual(["started_at", { ascending: false }]);
    expect(st.orders).toContainEqual(["id", { ascending: false }]); // newest call links first, before the 200 cap
    const a = st.ask.mock.calls[0]![0];
    expect(a).toMatchObject({ companyId: "co1", userId: "u1", sessionIds: ["s-new"], save: false, chatId: null });
    expect(a.question).toContain("TO Dana Smith (VP)");
  });
  it("refused without an AI call: not a due email step, or a deal with no call (409); a step you can't see (404)", async () => {
    st.items = [item({ step: { kind: "call", subject: "Call", text: "" } })];
    expect((await post({ enrolmentId: E1 })).status).toBe(409);
    st.items = [item({ state: "paused" })];
    expect((await post({ enrolmentId: E1 })).status).toBe(409);
    st.items = [item()];
    st.links = [];
    expect((await post({ enrolmentId: E1 })).status).toBe(409);
    st.enrolment = null;
    expect((await post({ enrolmentId: E1 })).status).toBe(404);
    expect(st.ask).not.toHaveBeenCalled();
  });
  it("suppressed reads as suppressed; a failed read is a 500, not an empty draft", async () => {
    st.ask.mockResolvedValueOnce({ ok: true, chatId: null, answer: null, citations: [], suppressed: true });
    expect(await (await post({ enrolmentId: E1 })).json()).toEqual({ draft: null, suppressed: true });
    st.linksErr = { message: "x" };
    expect((await post({ enrolmentId: E1 })).status).toBe(500);
  });
  it("links: the template's booking link is kept; a link the template doesn't hold is refused, never returned", async () => {
    st.items = [item({ step: { kind: "email", subject: "Time?", text: "Pick a time: https://cal.example.com/rae" } })];
    st.ask.mockResolvedValueOnce({ ok: true, chatId: null, answer: "Hi Dana, want to talk next week? [1]", citations: [], suppressed: false });
    const kept = await (await post({ enrolmentId: E1 })).json();
    expect(kept.draft).toBe("Hi Dana, want to talk next week?\n\nhttps://cal.example.com/rae");
    expect(st.ask.mock.calls[0]![0].question).toContain("Keep every link in the template text exactly as written");
    st.ask.mockResolvedValueOnce({ ok: true, chatId: null, answer: "Book here: https://cal.example.com/rae-cole", citations: [], suppressed: false });
    const r = await post({ enrolmentId: E1 });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/link that isn't in the template/);
  });
});
