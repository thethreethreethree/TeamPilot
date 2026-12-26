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
 * /api/coach/remote/accounts/:aid/brief (0409; Gong F13.4, F21.2). Pinned: the account is opened through the caller's
 * client first (unknown → 404, no AI); once per basis; the calls it read are stored for erasure; a point with no line is
 * dropped; no calls / no transcripts / suppressed say so and store nothing; a brief over a call now hidden from the
 * reader isn't shown.
 */
const st = vi.hoisted(() => ({
  account: { id: "a1", company_id: "co1" } as unknown,
  latest: null as unknown,
  stored: null as unknown,
  links: [{ id: 1, session_id: "s1" }] as Array<{ id: number; session_id: string }>,
  sessions: [{ id: "s1", started_at: "2026-11-20T10:00:00Z", context: "phone", session_kind: "sales" }] as unknown[],
  calls: [{ sessionId: "s1", startedAt: "2026-11-20T10:00:00Z", version: 2, lines: [{ seq: 1, speaker: "customer", text: "Budget is the issue.", atMs: 1000 }] }] as unknown,
  ai: { text: "" } as { text: string; suppressed?: boolean },
  aiCalls: 0,
  inserts: [] as unknown[],
  hidden: new Set<string>(),
  openable: null as string[] | null,
  /** Stored briefs, newest first, when a test needs more than one (each read honors a basis filter). */
  briefs: null as Array<{ basis: string; brief: unknown; created_at: string }> | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => new Set(ids.filter((i) => st.hidden.has(i)))) }));
vi.mock("@/lib/coach/remote/revenue/accounts", () => ({ AccountReadError: class extends Error {} }));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({ loadCallsByIds: vi.fn(async () => st.calls) }));
vi.mock("@/lib/claude", () => ({ accountBriefCoach: vi.fn(async () => (st.aiCalls++, st.ai)) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  let inIds: string[] = [];
  let basis: string | null = null;
  for (const m of ["select", "order", "limit"]) b[m] = () => b;
  b.eq = (c: string, v: unknown) => ((c === "basis" ? (basis = String(v)) : null), b);
  b.in = (_c: string, ids: string[]) => ((inIds = ids), b);
  b.range = async (from: number) => ({ data: from !== 0 ? [] : table === "remote_prospect_calls" ? st.links : table === "remote_prospects_current" ? [{ id: "d1" }] : [], error: null });
  b.maybeSingle = async () => ({ data: table === "accounts" || table === "accounts_current" ? st.account : table === "account_briefs" ? (st.briefs ? (st.briefs.find((x) => basis === null || x.basis === basis) ?? null) : (st.latest ?? st.stored)) : null, error: null });
  b.then = (res: (v: unknown) => unknown) =>
    res(
      table === "remote_prospects_current"
        ? { data: [{ id: "d1" }], error: null }
        : table === "coaching_sessions"
          ? { data: st.openable ? st.openable.map((id) => ({ id })) : (st.sessions as Array<{ id: string }>).filter((x) => !inIds.length || inIds.includes(x.id)).concat(inIds.filter((i) => !(st.sessions as Array<{ id: string }>).some((x) => x.id === i)).map((id) => ({ id }))), error: null }
          : table === "account_briefs"
            ? { data: st.briefs ? st.briefs.filter((x) => basis === null || x.basis === basis) : [st.latest ?? st.stored].filter(Boolean), error: null }
            : { data: [], error: null },
    );
  b.insert = async (row: unknown) => (st.inserts.push(row), (st.stored = { brief: (row as { brief: unknown }).brief, created_at: "now" }), { error: null });
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: q }) }));
// C-ACCT-07: the churn alert's own rules are in churnRisk.test.ts; here, that a NEW brief asks it and a stored one doesn't.
const churn = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("@/lib/coach/remote/revenue/churnRisk", () => ({ alertChurnRisk: vi.fn(async (_a: unknown, x: unknown) => (churn.calls.push(x), 0)) }));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";
import { accountBriefCoach } from "@/lib/claude";
const P = { params: Promise.resolve({ aid: "11111111-1111-4111-8111-111111111111" }) };
const run = () => POST(new NextRequest("http://x/api", { method: "POST" }), P);
const good = JSON.stringify({ standing: "Price-sensitive.", happened: [{ text: "Wants lower cost.", cites: [{ call: 1, seq: 1 }] }, { text: "Uncited.", cites: [] }], risks: [], next: [] });
beforeEach(() => {
  st.account = { id: "a1", company_id: "co1" };
  st.latest = null;
  st.stored = null;
  st.links = [{ id: 1, session_id: "s1" }];
  st.sessions = [{ id: "s1", started_at: "2026-11-20T10:00:00Z", context: "phone", session_kind: "sales" }];
  st.calls = [{ sessionId: "s1", startedAt: "2026-11-20T10:00:00Z", version: 2, lines: [{ seq: 1, speaker: "customer", text: "Budget is the issue.", atMs: 1000 }] }];
  st.ai = { text: good };
  st.aiCalls = 0;
  st.inserts = [];
  st.hidden = new Set();
  st.openable = null;
  st.briefs = null;
});

describe("the account brief", () => {
  it("an account the caller can't open → 404, no AI", async () => {
    st.account = null;
    expect((await run()).status).toBe(404);
    expect(st.aiCalls).toBe(0);
  });
  it("writes once per basis; stores the calls it read; drops an uncited point", async () => {
    const j = await (await run()).json();
    expect(j.brief.happened.map((p: { text: string }) => p.text)).toEqual(["Wants lower cost."]);
    expect(st.inserts[0]).toMatchObject({ account_id: "11111111-1111-4111-8111-111111111111", basis: "s1:2,#health-v2", session_ids: ["s1"] });
    expect(churn.calls).toEqual([{ companyId: "co1", accountId: "11111111-1111-4111-8111-111111111111", actorId: "u1" }]);
    await run();
    expect(st.aiCalls).toBe(1);
    expect(churn.calls).toHaveLength(1); // the stored brief, returned again, alerts no one
  });
  it("no linked calls, no transcripts, or the coach suppressed → said, nothing stored", async () => {
    st.links = [];
    expect((await run()).status).toBe(409);
    st.links = [{ id: 1, session_id: "s1" }];
    st.calls = [];
    expect((await run()).status).toBe(409);
    st.calls = [{ sessionId: "s1", startedAt: "x", version: 1, lines: [{ seq: 1, speaker: "customer", text: "x", atMs: 0 }] }];
    st.ai = { text: "", suppressed: true };
    expect((await run()).status).toBe(409);
    expect(st.inserts).toEqual([]);
  });
  it("GET: stale when the calls changed; not shown when a call it read is now hidden from the reader", async () => {
    st.latest = { basis: "s1:1", brief: { standing: "", happened: [], risks: [], next: [] }, created_at: "then" };
    const j = await (await GET(new NextRequest("http://x/api"), P)).json();
    expect(j.stale).toBe(true);
    st.hidden = new Set(["s1"]);
    expect((await (await GET(new NextRequest("http://x/api"), P)).json()).brief).toBeNull();
  });
  it("GET: a brief read from a call this reader can't open (a teammate's, outside their tree) isn't shown", async () => {
    st.latest = { basis: "s1:1,s2:1", brief: { standing: "", happened: [], risks: [], next: [] }, created_at: "then" };
    st.openable = ["s1"];
    expect((await (await GET(new NextRequest("http://x/api"), P)).json()).brief).toBeNull();
  });
  it("reads the newest phone and video sales calls, never an in-person one in their place", async () => {
    st.links = [1, 2, 3].map((n) => ({ id: n, session_id: `s${n}` }));
    st.sessions = [
      { id: "s1", started_at: "2026-11-01T10:00:00Z", context: "phone", session_kind: "sales" },
      { id: "s2", started_at: "2026-11-25T10:00:00Z", context: "in_person", session_kind: "sales" },
      { id: "s3", started_at: "2026-11-20T10:00:00Z", context: "video", session_kind: "sales" },
    ];
    const { loadCallsByIds } = await import("@/lib/coach/remote/revenue/dealCalls");
    await run();
    expect((loadCallsByIds as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1]).toEqual(["s3", "s1"]);
  });
  it("C-AI-05: ?window= keeps only that time frame's calls before the newest are picked; off the list is a 400", async () => {
    const { loadCallsByIds } = await import("@/lib/coach/remote/revenue/dealCalls");
    st.links = [{ id: 1, session_id: "s1" }, { id: 2, session_id: "s2" }];
    const recent = new Date(Date.now() - 5 * 86_400_000).toISOString();
    st.sessions = [{ id: "s1", started_at: "2026-01-20T10:00:00Z", context: "phone", session_kind: "sales" }, { id: "s2", started_at: recent, context: "video", session_kind: "sales" }];
    vi.mocked(loadCallsByIds).mockClear();
    await POST(new NextRequest("http://x/api?window=30", { method: "POST" }), P);
    expect(vi.mocked(loadCallsByIds).mock.calls[0]![1]).toEqual(["s2"]);
    await run();
    expect(vi.mocked(loadCallsByIds).mock.calls[1]![1]).toEqual(["s2", "s1"]);
    vi.mocked(loadCallsByIds).mockClear();
    expect((await POST(new NextRequest("http://x/api?window=1", { method: "POST" }), P)).status).toBe(400);
    expect((await GET(new NextRequest("http://x/api?window=1"), P)).status).toBe(400);
    expect(loadCallsByIds).not.toHaveBeenCalled();
  });
  it("C-AI-05: a frame with no transcribed call says to pick a longer one", async () => {
    st.calls = [];
    const r = await POST(new NextRequest("http://x/api?window=30", { method: "POST" }), P);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/in this time frame/);
  });
  it("each time frame finds the brief written from its own calls, not the newest of any frame (Accounts review 2026-12-21)", async () => {
    const body = (standing: string) => ({ standing, happened: [], risks: [], next: [] });
    // Newest first: a brief from another frame's calls, then one written from exactly the calls in this frame.
    st.briefs = [
      { basis: "s9:1,#health-v2", brief: body("Other frame."), created_at: "2026-11-25" },
      { basis: "s1:2,#health-v2", brief: body("This frame."), created_at: "2026-11-21" },
    ];
    let j = await (await GET(new NextRequest("http://x/api?window=30"), P)).json();
    expect(j.brief.standing).toBe("This frame.");
    expect(j.stale).toBe(false);
    // With none written from this frame's calls, the newest is shown and marked stale.
    st.briefs = [{ basis: "s9:1,#health-v2", brief: body("Other frame."), created_at: "2026-11-25" }];
    j = await (await GET(new NextRequest("http://x/api?window=30"), P)).json();
    expect(j.brief.standing).toBe("Other frame.");
    expect(j.stale).toBe(true);
  });
  it("an older brief the reader may open is shown when the newest quotes a call hidden from them (supervisor 2026-12-21)", async () => {
    const body = (standing: string) => ({ standing, happened: [], risks: [], next: [] });
    st.hidden = new Set(["s9"]);
    st.briefs = [
      { basis: "s9:1,#health-v2", brief: body("Quotes a hidden call."), created_at: "2026-11-25" },
      { basis: "s8:1,#health-v2", brief: body("Older, open to them."), created_at: "2026-11-22" },
    ];
    const j = await (await GET(new NextRequest("http://x/api?window=30"), P)).json();
    expect(j.brief.standing).toBe("Older, open to them.");
    expect(j.stale).toBe(true);
    // Every brief shut to them: none, never the hidden one.
    st.briefs = [{ basis: "s9:1,#health-v2", brief: body("Quotes a hidden call."), created_at: "2026-11-25" }];
    expect((await (await GET(new NextRequest("http://x/api?window=30"), P)).json()).brief).toBeNull();
  });
});

describe("a second press while the first brief is written (sweep 2026-12-26)", () => {
  it("is a 409 building, and the AI is asked once; the key is the account and a hash of the basis", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(accountBriefCoach).mockImplementationOnce(async () => {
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
    expect(claim.keys.at(-1)).toMatch(/^account_brief:11111111-1111-4111-8111-111111111111:[0-9a-f]{64}$/);
  });
});
