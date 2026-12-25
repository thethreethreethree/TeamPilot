import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const who = vi.hoisted(() => ({ ctx: { userId: "adm", companyId: "co1", isAdmin: true } as unknown }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => who.ctx) }));
const st = vi.hoisted(() => ({
  inserts: [] as Array<{ t: string; row: unknown }>,
  audits: [] as unknown[],
  eqs: [] as Array<[string, string, unknown]>,
  afters: [] as Array<() => Promise<void>>,
  scans: [] as Array<[string, unknown]>,
  recentErr: null as unknown,
  phrase: { id: "p1" } as unknown,
  recent: null as string[] | null,
  failScan: "" as string,
  open: 0,
  maxOpen: 0,
  activeFails: false,
  retireErr: null as unknown,
  claim: ["won"] as string[],
  claims: [] as Array<{ scope: string; key: string; companyId: string }>,
  released: [] as string[],
  stale: false,
  // How old the claim another add holds is, in ms; null leaves releaseStaleOnce answering `stale` (review round 42).
  claimAgeMs: null as number | null,
  claimThrows: false,
}));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: vi.fn(async (_a: unknown, c: { scope: string; key: string; companyId: string }) => {
    if (st.claimThrows) throw new Error("once claim failed: connection reset");
    return (st.claims.push(c), st.claim.shift() ?? "won");
  }),
  releaseOnce: vi.fn(async (_a: unknown, c: { key: string }) => void st.released.push(c.key)),
  // Like the real one: only a claim older than the route's window is removed.
  releaseStaleOnce: vi.fn(async (_a: unknown, _c: unknown, olderThanMs: number) => (st.claimAgeMs === null ? st.stale : st.claimAgeMs > olderThanMs)),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => st.afters.push(fn) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_a: unknown, e: unknown) => (st.audits.push(e), true)) }));
vi.mock("@/lib/coach/remote/hidePhrases", async (orig) => ({
  sameHidePhrase: (await orig<typeof import("@/lib/coach/remote/hidePhrases")>()).sameHidePhrase,
  hiddenCallsForCompany: vi.fn(async () => [{ sessionId: "s9", label: "Acme", startedAt: "2026-11-20T10:00:00Z", repId: "rep1", phrases: ["retired phrase"] }]),
  activeHidePhrases: vi.fn(async () => {
    if (st.activeFails) throw new Error("hide phrases read failed: boom");
    return [{ id: "p1", phrase: "personal call" }];
  }),
  scanCallForHidePhrases: vi.fn(async (_a: unknown, id: string, only: unknown) => {
    st.scans.push([id, only]);
    st.open++;
    st.maxOpen = Math.max(st.maxOpen, st.open);
    await new Promise((r) => setTimeout(r, 0));
    st.open--;
    return id === st.failScan ? null : [];
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "gte", "order"]) q[m] = () => q;
      q.eq = (c: string, v: unknown) => (st.eqs.push([t, c, v]), q);
      q.limit = async () => (st.recentErr ? { data: null, error: st.recentErr } : { data: (st.recent ?? ["s1", "s2"]).map((id) => ({ id })), error: null });
      q.maybeSingle = async () => ({ data: st.phrase, error: null });
      if (t === "profiles") q.then = (res: (v: unknown) => unknown) => res({ data: [{ id: "rep1", full_name: "Ana" }], error: null });
      q.range = async (f: number) =>
        f > 0 ? { data: [], error: null } : t === "call_hides" ? { data: [{ id: "h1", phrase_id: "p1" }, { id: "h2", phrase_id: "p1" }], error: null } : t === "call_unhides" ? { data: [{ hide_id: "h2" }], error: null } : { data: [], error: null };
      if (t !== "profiles") q.then = (res: (v: unknown) => unknown) =>
        res(t === "call_hides" ? { data: [{ id: "h1", phrase_id: "p1" }, { id: "h2", phrase_id: "p1" }], error: null } : t === "call_unhides" ? { data: [{ hide_id: "h2" }], error: null } : { data: [], error: null });
      q.insert = (row: unknown) => {
        st.inserts.push({ t, row });
        const r: Record<string, unknown> = { select: () => r, maybeSingle: async () => ({ data: { id: "p-new" }, error: null }) };
        r.then = (res: (v: unknown) => unknown) => res({ error: t === "hide_phrase_retirements" ? st.retireErr : null });
        return r;
      };
      return q;
    },
  }),
}));
import { GET, POST, DELETE } from "../route";

const req = (method: string, body?: unknown) => new Request("http://x", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }) as never;
const P1 = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  who.ctx = { userId: "adm", companyId: "co1", isAdmin: true };
  Object.assign(st, { inserts: [], audits: [], eqs: [], afters: [], scans: [], recentErr: null, phrase: { id: P1 }, recent: null, failScan: "", open: 0, maxOpen: 0, activeFails: false, retireErr: null, claim: ["won"], claims: [], released: [], stale: false, claimAgeMs: null, claimThrows: false });
});

describe("hide phrases (0337)", () => {
  it("not an admin → 403 on every verb, nothing written", async () => {
    who.ctx = { userId: "m", companyId: "co1", isAdmin: false };
    expect(((await GET(req("GET"))) as Response).status).toBe(403);
    expect(((await POST(req("POST", { phrase: "personal call" }))) as Response).status).toBe(403);
    expect(((await DELETE(req("DELETE", { phraseId: P1 }))) as Response).status).toBe(403);
    expect(st.inserts).toEqual([]);
  });
  it("GET counts only hides that weren't unhidden", async () => {
    const j = (await ((await GET(req("GET"))) as Response).json()) as { phrases: Array<{ hiding: number }> };
    expect(j.phrases).toEqual([{ id: "p1", phrase: "personal call", hiding: 1 }]);
  });
  it("GET lists the hidden calls with the rep's name, even ones a retired phrase hid", async () => {
    const j = (await ((await GET(req("GET"))) as Response).json()) as { hiddenCalls: unknown[] };
    expect(j.hiddenCalls).toEqual([{ sessionId: "s9", label: "Acme", startedAt: "2026-11-20T10:00:00Z", rep: "Ana", phrases: ["retired phrase"] }]);
  });
  it("POST adds for the admin's company, audits, and checks recent calls for that phrase only, after the response", async () => {
    const r = (await POST(req("POST", { phrase: "  private matter " }))) as Response;
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ checking: 2 });
    expect(st.inserts[0]).toEqual({ t: "hide_phrases", row: { company_id: "co1", phrase: "private matter", created_by: "adm" } });
    expect(st.audits).toEqual([expect.objectContaining({ action: "call.hide_phrase_add" })]);
    expect(st.eqs).toContainEqual(["coaching_sessions", "company_id", "co1"]);
    expect(st.scans).toEqual([]);
    for (const f of st.afters) await f();
    expect(st.scans).toEqual([["s1", [{ id: "p-new", phrase: "private matter" }]], ["s2", [{ id: "p-new", phrase: "private matter" }]]]);
  });
  it("checks recent calls five at a time, every one of them, and logs the ones it couldn't check (review 2026-12-20)", async () => {
    st.recent = Array.from({ length: 12 }, (_, i) => `s${i}`);
    st.failScan = "s4";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await POST(req("POST", { phrase: "private matter" }));
      for (const f of st.afters) await f();
      expect(st.scans.map((x) => x[0]).sort()).toEqual([...st.recent].sort());
      expect(st.maxOpen).toBeLessThanOrEqual(5);
      expect(st.maxOpen).toBeGreaterThan(1);
      expect(spy.mock.calls.some((c) => String(c[0]).includes("1 of 12 recent calls couldn't be checked"))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
  it("a failed recent-calls read says so (checking: null), not 'no calls'", async () => {
    st.recentErr = { message: "boom" };
    expect(await ((await POST(req("POST", { phrase: "private matter" }))) as Response).json()).toMatchObject({ checking: null });
  });
  // Sweep 2026-12-25: hide_phrases has no unique key, so an add pressed again after a lost answer made the phrase twice.
  it("an add of a phrase already active answers with its row and writes nothing, however it is spaced or cased", async () => {
    const r = (await POST(req("POST", { phrase: "  Personal   CALL " }))) as Response;
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, phraseId: "p1", existing: true, checking: 0 });
    expect(st.inserts).toEqual([]);
    expect(st.audits).toEqual([]);
    expect(st.afters).toEqual([]);
  });
  it("a failed read of the active phrases refuses in words and adds nothing", async () => {
    st.activeFails = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const r = (await POST(req("POST", { phrase: "private matter" }))) as Response;
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: "Couldn't add the phrase. Try again in a moment." });
      expect(st.inserts).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
  it("a too-short phrase → 400", async () => {
    expect(((await POST(req("POST", { phrase: "ab" }))) as Response).status).toBe(400);
  });
  it("DELETE retires a phrase of this company (404 otherwise) and audits", async () => {
    st.phrase = null;
    expect(((await DELETE(req("DELETE", { phraseId: P1 }))) as Response).status).toBe(404);
    st.phrase = { id: P1 };
    expect(((await DELETE(req("DELETE", { phraseId: P1 }))) as Response).status).toBe(200);
    expect(st.inserts).toEqual([{ t: "hide_phrase_retirements", row: { phrase_id: P1, company_id: "co1", retired_by: "adm" } }]);
    expect(st.audits).toEqual([expect.objectContaining({ action: "call.hide_phrase_retire" })]);
  });
  // Sweep 2026-12-25: a repeat Retire hits the retirements' unique key and writes no second audit row.
  it("a repeat Retire answers ok and writes no second audit row", async () => {
    st.retireErr = { code: "23505", message: "duplicate" };
    const r = (await DELETE(req("DELETE", { phraseId: P1 }))) as Response;
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, alreadyRetired: true });
    expect(st.audits).toEqual([]);
  });
  // Sweep 2026-12-25 (0593): two adds of one phrase at once both found it missing and both inserted it.
  it("an add claims (company, phrase hash) first, never the words, and gives the claim back after", async () => {
    const r = (await POST(req("POST", { phrase: "  Private   MATTER " }))) as Response;
    expect(r.status).toBe(201);
    expect(st.claims).toHaveLength(1);
    const c = st.claims[0]!;
    expect(c.scope).toBe("hide_phrase");
    expect(c.companyId).toBe("co1");
    expect(c.key).toMatch(/^co1:[0-9a-f]{64}$/);
    expect(c.key.toLowerCase()).not.toContain("private");
    expect(st.released).toEqual([c.key]);
    // The same phrase spaced or cased differently claims the same key.
    await POST(req("POST", { phrase: "private matter" }));
    expect(st.claims[1]!.key).toBe(c.key);
  });
  it("another add holding the claim, with the phrase not written yet: 409 in words, nothing written, nothing given back", async () => {
    st.claim = ["taken"];
    const r = (await POST(req("POST", { phrase: "private matter" }))) as Response;
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "Another add of this phrase started less than a minute ago and may not have finished, so it was not added a second time. Check the list: if it is not there in a minute, add it again." });
    expect(st.inserts).toEqual([]);
    expect(st.audits).toEqual([]);
    expect(st.released).toEqual([]);
  });
  it("another add holding the claim that already wrote it: answered with its row", async () => {
    st.claim = ["taken"];
    const r = (await POST(req("POST", { phrase: "personal call" }))) as Response;
    expect(await r.json()).toEqual({ ok: true, phraseId: "p1", existing: true, checking: 0 });
    expect(st.inserts).toEqual([]);
  });
  it("a hold left by an add that died part-way is replaced, and this add goes ahead", async () => {
    st.claim = ["taken", "won"];
    st.stale = true;
    const r = (await POST(req("POST", { phrase: "private matter" }))) as Response;
    expect(r.status).toBe(201);
    expect(st.claims).toHaveLength(2);
    expect(st.inserts.map((i) => i.t)).toEqual(["hide_phrases"]);
    expect(st.released).toHaveLength(1);
  });
  // Review round 42 (R3): a claim held by an add that started seconds ago is live, and is never taken over.
  it("a claim another add took five seconds ago is not replaced: 409, nothing written", async () => {
    st.claim = ["taken", "won"];
    st.claimAgeMs = 5_000;
    const r = (await POST(req("POST", { phrase: "private matter" }))) as Response;
    expect(r.status).toBe(409);
    expect(st.claims).toHaveLength(1);
    expect(st.inserts).toEqual([]);
  });
  it("a claim left two minutes ago is replaced, and this add goes ahead", async () => {
    st.claim = ["taken", "won"];
    st.claimAgeMs = 120_000;
    const r = (await POST(req("POST", { phrase: "private matter" }))) as Response;
    expect(r.status).toBe(201);
    expect(st.inserts.map((i) => i.t)).toEqual(["hide_phrases"]);
  });
  // Review round 42 (R8): a claim that fails is a refusal in words, never an add that goes ahead unclaimed.
  it("a claim that throws refuses in words, writes nothing and gives nothing back", async () => {
    st.claimThrows = true;
    const r = (await POST(req("POST", { phrase: "private matter" }))) as Response;
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "Couldn't add the phrase. Try again in a moment." });
    expect(st.inserts).toEqual([]);
    expect(st.audits).toEqual([]);
    expect(st.released).toEqual([]);
  });
  it("an existing phrase found under the claim still gives the claim back", async () => {
    await POST(req("POST", { phrase: "personal call" }));
    expect(st.released).toHaveLength(1);
  });
});
