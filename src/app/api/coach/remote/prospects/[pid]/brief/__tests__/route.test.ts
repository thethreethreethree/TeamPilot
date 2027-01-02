import { describe, it, expect, vi, beforeEach } from "vitest";
// The run claim (sweep 2026-12-26), held in memory: a key held by a run still going answers 409 `building`.
const claim = vi.hoisted(() => ({ held: new Set<string>(), keys: [] as string[] }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      if (claim.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.held.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.held.delete(a.key);
      }
    },
  };
});

/**
 * /api/coach/remote/prospects/:pid/brief (0374; Gong F20.3, F20.4). Pinned: once per basis (the same calls and versions
 * return the stored brief without an AI call); a changed basis reads as stale; suppressed / unusable / no calls say so
 * and store nothing; the deal is opened through the caller's client first.
 */
const st = vi.hoisted(() => ({
  deal: { id: "d1", company_id: "co1" } as unknown,
  dealErr: null as null | { message: string },
  latest: null as unknown,
  stored: null as unknown,
  dealCalls: { calls: [{ sessionId: "s1", startedAt: "2026-11-20T10:00:00Z", version: 2, lines: [{ seq: 1, speaker: "customer", text: "March.", atMs: 1000 }] }], linked: 1 } as unknown,
  ai: { text: "" } as { text: string; suppressed?: boolean },
  aiCalls: 0,
  inserts: [] as unknown[],
  hidden: new Set<string>(),
  decisions: [] as unknown[],
  decErr: null as unknown,
  decQueries: [] as unknown[],
  briefRows: null as unknown[] | null,
}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => new Set(ids.filter((i) => st.hidden.has(i)))) }));
vi.mock("@/lib/coach/remote/revenue/briefAccess", () => ({ notOpenableBy: vi.fn(async (_d: unknown, _a: unknown, _u: unknown, ids: string[]) => new Set(ids.filter((i) => st.hidden.has(i)))) }));
vi.mock("server-only", () => ({}));
// No call of the deal was erased in the last 15 minutes (review round 72 checks it before the AI runs).
vi.mock("@/lib/coach/remote/revenue/dealEraseWait", async (o) => ({ ...(await o<typeof import("@/lib/coach/remote/revenue/dealEraseWait")>()), dealCallJustErased: async () => false }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async () => st.dealCalls) }));
vi.mock("@/lib/claude", () => ({ dealBriefCoach: vi.fn(async () => (st.aiCalls++, st.ai)) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  let basis: string | undefined;
  for (const m of ["select", "order", "limit"]) b[m] = () => b;
  b.eq = (c: string, v: unknown) => ((c === "basis" ? (basis = String(v)) : null), b);
  // deal_briefs: newest first; a basis filter keeps only rows of that basis (rows without one, as some fixtures, match any).
  const briefRow = () => {
    const rows = ((st.briefRows ?? [st.latest ?? st.stored]) as Array<{ basis?: string } | null>).filter((r) => r && (basis === undefined || r.basis === undefined || r.basis === basis));
    return rows.at(-1) ?? null;
  };
  b.maybeSingle = async () => ({ data: table === "remote_prospects" ? st.deal : table === "deal_briefs" ? briefRow() : null, error: table === "remote_prospects" ? st.dealErr : null });
  b.range = async (f: number) => (st.decQueries.push(table), { data: f > 0 ? [] : st.decisions, error: st.decErr });
  b.insert = async (row: unknown) => (st.inserts.push(row), (st.stored = { brief: (row as { brief: unknown }).brief, created_at: "now" }), { error: null });
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: q }) }));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";
import { dealBriefCoach } from "@/lib/claude";
const P = { params: Promise.resolve({ pid: "11111111-1111-4111-8111-111111111111" }) };
const run = () => POST(new NextRequest("http://x/api", { method: "POST" }), P);
const good = JSON.stringify({ standing: "Wants March.", happened: [{ text: "Set a March deadline.", cites: [{ call: 1, seq: 1 }] }], risks: [], next: [] });

beforeEach(() => {
  st.hidden = new Set();
  st.latest = null;
  st.stored = null;
  st.ai = { text: good };
  st.aiCalls = 0;
  st.inserts = [];
  st.decisions = [];
  st.decErr = null;
  st.decQueries = [];
  st.dealErr = null;
});

describe("R20a: the brief comes with its id and its step decisions", () => {
  it("allowed: GET returns briefId and each step's replayed state", async () => {
    st.latest = { id: 7, basis: "s1:2", brief: JSON.parse(good), created_at: "now" };
    st.decisions = [{ step: 0, decision: "declined", task_id: null, actor_id: "u1", created_at: "2026-12-06T10:00:00Z" }];
    const j = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(j.briefId).toBe(7);
    expect(j.steps).toEqual({ 0: { state: "declined", taskId: null, actorId: "u1", at: "2026-12-06T10:00:00Z" } });
    expect(st.decQueries).toContain("deal_step_decisions");
    expect(j.callDates).toEqual({ s1: "2026-11-20T10:00:00Z" }); // R20b
  });
  // Review fix: a brief another request saved a moment earlier (this run's insert lost the race, stored:false) may already
  // carry decisions; the answer reads them instead of claiming none.
  it("a newly written brief still answers with any decisions already on it", async () => {
    st.ai = { text: good };
    st.decisions = [{ step: 0, decision: "declined", task_id: null, actor_id: "u2", created_at: "2026-12-06T10:00:00Z" }];
    const j = await (await run()).json();
    expect(j.steps).toMatchObject({ 0: { state: "declined" } });
  });
  it("refused: a failed decisions read is steps: null (the panel says so), never {} (nothing decided)", async () => {
    st.latest = { id: 7, basis: "s1:2", brief: JSON.parse(good), created_at: "now" };
    st.decErr = { message: "boom" };
    const j = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(j.steps).toBeNull();
    expect(j.brief).toBeTruthy();
  });
});

describe("the deal brief", () => {
  it("a failed deal read is a 500, not \"Deal not found\" (review 2026-12-14)", async () => {
    st.deal = null;
    st.dealErr = { message: "timeout" };
    expect((await run()).status).toBe(500);
    expect((await GET(new NextRequest("http://x/api"), P)).status).toBe(500);
    st.deal = { id: "d1", company_id: "co1" };
  });
  it("writes once per basis, storing a cited brief", async () => {
    const j = await (await run()).json();
    expect(j.brief.happened[0].cites[0]).toEqual({ sessionId: "s1", seq: 1, atMs: 1000 });
    expect(st.inserts).toEqual([expect.objectContaining({ prospect_id: "11111111-1111-4111-8111-111111111111", basis: "s1:2", company_id: "co1" })]);
    await run();
    expect(st.aiCalls).toBe(1); // the second run returned the stored one
  });
  it("a brief on an older basis reads as stale", async () => {
    st.latest = { basis: "s1:1", brief: { standing: "", happened: [], risks: [], next: [] }, created_at: "t" };
    expect(await (await GET(new NextRequest("http://x/api"), P)).json()).toMatchObject({ stale: true });
    st.latest = { basis: "s1:2", brief: { standing: "", happened: [], risks: [], next: [] }, created_at: "t" };
    expect(await (await GET(new NextRequest("http://x/api"), P)).json()).toMatchObject({ stale: false });
  });
  // Review fix: after a call is unlinked the calls go back to an earlier set; that set's stored brief is current again,
  // even with a newer row on record — so the panel and the step decisions agree on which brief is current.
  it("the brief for the deal's calls as they are now wins over a newer one for other calls", async () => {
    st.briefRows = [
      { id: 1, basis: "s1:2", brief: { standing: "A", happened: [], risks: [], next: [] }, created_at: "t1" },
      { id: 2, basis: "s1:2|s9:1", brief: { standing: "B", happened: [], risks: [], next: [] }, created_at: "t2" },
    ];
    const j = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(j).toMatchObject({ briefId: 1, stale: false, brief: { standing: "A" } });
    st.briefRows = [{ id: 2, basis: "s1:2|s9:1", brief: { standing: "B", happened: [], risks: [], next: [] }, created_at: "t2" }];
    expect(await (await GET(new NextRequest("http://x/api"), P)).json()).toMatchObject({ briefId: 2, stale: true });
    st.briefRows = null;
  });
  it("suppressed (409) or unusable (502) store nothing", async () => {
    st.ai = { text: "", suppressed: true };
    expect((await run()).status).toBe(409);
    st.ai = { text: "not json" };
    expect((await run()).status).toBe(502);
    expect(st.inserts).toEqual([]);
  });
  it("no linked calls → says to link them (409); a deal the caller can't see → 404", async () => {
    const keep = st.dealCalls;
    st.dealCalls = { calls: [], linked: 0 };
    expect((await run()).status).toBe(409);
    st.dealCalls = keep;
    const d = st.deal;
    st.deal = null;
    expect((await run()).status).toBe(404);
    st.deal = d;
  });
  it("a stored brief written from a call now hidden from the reader isn't served to them (review 2026-11-27)", async () => {
    st.latest = { basis: "s1:2", brief: { standing: "Wants March.", happened: [], risks: [], next: [] }, created_at: "t" };
    st.hidden = new Set(["s1"]);
    expect(await (await GET(new NextRequest("http://x/api"), P)).json()).toEqual({ available: true, brief: null });
  });
  it("C-AI-05: ?window= reads only that time frame's calls; a value off the list is a 400 before any read", async () => {
    const { loadDealCalls } = await import("@/lib/coach/remote/revenue/dealCalls");
    vi.mocked(loadDealCalls).mockClear();
    await GET(new NextRequest("http://x/api?window=30"), P);
    const since = (vi.mocked(loadDealCalls).mock.calls[0]![2] as { since?: string }).since!;
    expect(Math.abs(Date.now() - 30 * 86_400_000 - Date.parse(since))).toBeLessThan(60_000);
    await run();
    expect((vi.mocked(loadDealCalls).mock.calls[1]![2] as { since?: string }).since).toBeUndefined();
    vi.mocked(loadDealCalls).mockClear();
    expect((await GET(new NextRequest("http://x/api?window=7"), P)).status).toBe(400);
    expect((await POST(new NextRequest("http://x/api?window=7", { method: "POST" }), P)).status).toBe(400);
    expect(loadDealCalls).not.toHaveBeenCalled();
  });
  it("C-AI-05: a frame with no transcribed call says to pick a longer one", async () => {
    const keep = st.dealCalls;
    st.dealCalls = { calls: [], linked: 4 };
    const r = await POST(new NextRequest("http://x/api?window=30", { method: "POST" }), P);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/in this time frame/);
    st.dealCalls = keep;
  });
});

describe("a second press while the first brief is written (sweep 2026-12-26)", () => {
  it("is a 409 building, and the AI is asked once; the key is the deal and a hash of the basis", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(dealBriefCoach).mockImplementationOnce(async () => {
      st.aiCalls++;
      await gate;
      return st.ai as never;
    });
    const first = run();
    await vi.waitFor(() => expect(st.aiCalls).toBe(1));
    const second = await run();
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    release();
    expect((await first).status).toBe(200);
    expect(st.aiCalls).toBe(1);
    expect(claim.keys.at(-1)).toMatch(/^deal_brief:11111111-1111-4111-8111-111111111111:[0-9a-f]{64}$/);
  });
});
