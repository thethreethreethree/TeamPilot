import { describe, it, expect, vi, beforeEach } from "vitest";
import { engageDraftRunKey } from "@/lib/coach/remote/askRunKey";
// The run claim (sweep 2026-12-25): the real withAiRunClaim over a stand-in once_claims store.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => (claims.calls.push(["claim", c.key]), claims.held.has(c.key) ? "taken" : "won"),
  releaseOnce: async (_db: unknown, c: { key: string }) => void claims.calls.push(["release", c.key]),
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
});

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

describe("engage draft run claim (sweep 2026-12-25)", () => {
  const E2 = "22222222-2222-4222-8222-222222222222";
  it("allowed: holds the asker's key for this step and its call, and gives it back when the draft ends", async () => {
    expect((await post({ enrolmentId: E1 })).status).toBe(200);
    const key = engageDraftRunKey("u1", { enrolmentId: E1, sessionId: "s-new" });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    // Another step, or a newer call, is another key.
    st.enrolment = { id: E2, prospect_id: "d1" };
    st.items = [item({ enrolmentId: E2 })];
    await post({ enrolmentId: E2 });
    expect(claims.calls[2]![1]).toBe(engageDraftRunKey("u1", { enrolmentId: E2, sessionId: "s-new" }));
    expect(claims.calls[2]![1]).not.toBe(key);
  });
  it("refused: the same step pressed again while it is written is a 409 busy answer, and nothing is paid for", async () => {
    const key = engageDraftRunKey("u1", { enrolmentId: E1, sessionId: "s-new" });
    claims.held.add(key);
    const r = await post({ enrolmentId: E1 });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.ask).not.toHaveBeenCalled();
    expect(claims.calls).toEqual([["claim", key]]);
  });
  it("released when the run fails; a refusal before the run takes no claim", async () => {
    st.ask.mockRejectedValueOnce(new Error("model down"));
    await expect(post({ enrolmentId: E1 })).rejects.toThrow("model down");
    expect(claims.calls.map((c) => c[0])).toEqual(["claim", "release"]);
    claims.calls = [];
    st.links = [];
    expect((await post({ enrolmentId: E1 })).status).toBe(409);
    st.enrolment = null;
    expect((await post({ enrolmentId: E1 })).status).toBe(404);
    expect(claims.calls).toEqual([]);
  });
});
