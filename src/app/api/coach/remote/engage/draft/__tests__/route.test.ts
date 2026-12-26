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
  // C-ENG-20: the deal's collateral links and their counted opens.
  clinks: [] as unknown[],
  clinksErr: null as unknown,
  opens: [] as unknown[],
  opensErr: null as unknown,
  eqs: [] as unknown[][],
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
      for (const m of ["select", "in", "limit"]) b[m] = () => b;
      b.eq = (...a: unknown[]) => (st.eqs.push([table, ...a]), b);
      b.range = () => b;
      b.order = (...a: unknown[]) => (st.orders.push(a), b);
      b.maybeSingle = async () => ({ data: st.enrolment, error: null });
      b.then = (r: (v: unknown) => unknown) =>
        r(
          table === "remote_prospect_calls" ? { data: st.links, error: st.linksErr }
          : table === "collateral_links" ? { data: st.clinks, error: st.clinksErr }
          : table === "collateral_link_opens" ? { data: st.opens, error: st.opensErr }
          : { data: st.calls, error: null },
        );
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
  st.clinks = [];
  st.clinksErr = null;
  st.opens = [];
  st.opensErr = null;
  st.eqs = [];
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

  describe("what the buyer opened (C-ENG-20)", () => {
    const L = (id: string, name: string) => ({ id, name, created_by: "u1", created_at: "2026-12-01T00:00:00Z" });
    it("collateral the buyer opened goes into the question, newest open first, and is named in the answer; unopened collateral is not", async () => {
      st.clinks = [L("l1", "Pricing deck"), L("l2", "Case study"), L("l3", "Never opened")];
      st.opens = [
        { link_id: "l1", opened_at: "2026-12-20T09:00:00Z" },
        { link_id: "l2", opened_at: "2026-12-22T09:00:00Z" },
        { link_id: "l1", opened_at: "2026-12-21T09:00:00Z" },
      ];
      const r = await post({ enrolmentId: E1 });
      expect(r.status).toBe(200);
      const q = String(st.ask.mock.calls[0]![0].question);
      expect(q).toContain('"Case study" (last opened 2026-12-22), "Pricing deck" (last opened 2026-12-21)');
      expect(q).toMatch(/Never say or hint that anyone was seen opening it/);
      expect(q).toMatch(/It may not have been the person you are writing to/);
      expect(q).not.toContain("Never opened");
      // Only this step's deal's links (cross-exam round 53): by the enrolment's deal id, never another id.
      expect(st.eqs.filter((e) => e[0] === "collateral_links")).toEqual([["collateral_links", "prospect_id", "d1"]]);
      expect((await r.json()).opened).toEqual(["Case study", "Pricing deck"]);
    });
    it("six opened pieces: the five opened last are named, the same five the draft was told about", async () => {
      st.clinks = Array.from({ length: 6 }, (_, i) => L(`l${i}`, `Deck ${i}`));
      st.opens = Array.from({ length: 6 }, (_, i) => ({ link_id: `l${i}`, opened_at: `2026-12-2${i}T09:00:00Z` }));
      const r = await post({ enrolmentId: E1 });
      const named = (await r.json()).opened as string[];
      expect(named).toEqual(["Deck 5", "Deck 4", "Deck 3", "Deck 2", "Deck 1"]);
      const q = String(st.ask.mock.calls[0]![0].question);
      for (const n of named) expect(q).toContain(`"${n}"`);
      expect(q).not.toContain('"Deck 0"');
    });
    it("no collateral, or none opened: the question has no engagement line and nothing is named", async () => {
      st.clinks = [L("l3", "Never opened")];
      const r = await post({ enrolmentId: E1 });
      expect(String(st.ask.mock.calls[0]![0].question)).not.toMatch(/opened this collateral/);
      expect((await r.json()).opened).toEqual([]);
    });
    it.each([["links", "clinksErr"], ["opens", "opensErr"]] as const)("a failed %s read still drafts from the call, with no engagement line", async (_w, key) => {
      st.clinks = [L("l1", "Pricing deck")];
      st.opens = [{ link_id: "l1", opened_at: "2026-12-20T09:00:00Z" }];
      st[key] = { message: "down" };
      const r = await post({ enrolmentId: E1 });
      expect(r.status).toBe(200);
      expect(String(st.ask.mock.calls[0]![0].question)).not.toMatch(/opened this collateral/);
      expect((await r.json()).opened).toEqual([]);
    });
  });
});
