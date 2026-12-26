import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * /api/coach/remote/playbooks/draft (Gong C-PLAT-04 (2026-12-26)). Pinned:
 *   - signed out is a 401; someone the playbook write's own verdict (is_sales_coach_manager) refuses gets a 403 and no
 *     read, no AI (CLAUDE.md §2.2: the verdict is consumed, never re-derived);
 *   - too few won deals with calls is a plain refusal with the actual counts, and no AI or claim;
 *   - calls hidden from no-one (phrase hide or private mark), calls the caller's client can't open, and a call on both a
 *     won and a lost deal never reach the AI's text;
 *   - every citation must name a real line it was given; an element with none on a won-deal call is dropped, and the
 *     counts are the won and lost deals whose cited calls touched it;
 *   - a claim another press holds is a 409 `building` with no AI call; an AI failure is a plain sentence, nothing saved.
 */
type Row = Record<string, unknown>;
const st = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  manager: { data: true, error: null } as { data: unknown; error: unknown },
  user: { userId: "u1", companyId: "co1" } as { userId: string; companyId: string } | null,
  hidden: new Set<string>(),
  hiddenArgs: [] as Array<{ ids: string[]; viewer: string }>,
  loaded: [] as string[][],
  ai: { text: "" } as { text: string; suppressed?: boolean },
  aiThrows: null as unknown,
  prompts: [] as Array<{ system: string; user: string }>,
  keys: [] as string[],
  held: new Set<string>(),
  writes: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.user) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  NO_VIEWER: "00000000-0000-0000-0000-000000000000",
  hiddenFrom: vi.fn(async (_a: unknown, ids: string[], viewer: string) => {
    st.hiddenArgs.push({ ids, viewer });
    return new Set(ids.filter((i) => st.hidden.has(i)));
  }),
}));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({
  loadCallsByIds: vi.fn(async (_db: unknown, ids: string[]) => {
    st.loaded.push(ids);
    return ids.map((id) => ({ sessionId: id, startedAt: "2026-12-01T00:00:00Z", version: 1, lines: [1, 2, 3].map((seq) => ({ seq, speaker: "customer", text: `Words on ${id} line ${seq}.`, atMs: seq * 1000 })) }));
  }),
}));
vi.mock("@/lib/claude", () => ({
  playbookDraftCoach: vi.fn(async (a: { systemPrompt: string; userMessage: string }) => {
    st.prompts.push({ system: a.systemPrompt, user: a.userMessage });
    if (st.aiThrows) throw st.aiThrows;
    return st.ai;
  }),
}));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      st.keys.push(a.key);
      if (st.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      return run("won");
    },
  };
});

// A small in-memory PostgREST over st.tables. RLS is the table's contents: a row the caller can't see is not there.
function q(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let from = 0;
  let to = Infinity;
  const rows = () => (st.tables[table] ?? []).filter((r) => filters.every((f) => f(r))).slice(from, to + 1);
  const b: Record<string, unknown> = {
    select: () => b,
    order: () => b,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
    in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b),
    gte: (c: string, v: string) => (filters.push((r) => r[c] !== null && String(r[c]) >= v), b),
    limit: (n: number) => ((to = n - 1), b),
    range: (f: number, t: number) => ((from = f), (to = t), b),
    insert: (x: unknown) => (st.writes.push(`${table}:${JSON.stringify(x)}`), b),
    then: (res: (v: unknown) => unknown) => res({ data: rows(), error: null }),
  };
  return b;
}
const callerDb = { from: q, rpc: vi.fn(async (fn: string) => (fn === "is_sales_coach_manager" ? st.manager : { data: null, error: { message: "unexpected rpc" } })) };
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));

import { GET, POST, maxDuration } from "../route";
import { DRAFT_MAX_S } from "@/lib/coach/remote/revenue/playbookDraftRun";
import { LlmError } from "@/lib/llm/errors";

const get = () => GET(new NextRequest("http://x/api"));
const post = (body: string = "{}") => POST(new NextRequest("http://x/api", { method: "POST", body, headers: { "content-type": "application/json" } }));
const recent = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const deal = (id: string, status: string, daysAgo: number) => ({ id, status, last_call_at: recent(daysAgo) });
const session = (id: string, daysAgo: number, extra: Row = {}) => ({ id, started_at: recent(daysAgo), context: "phone", session_kind: "sales", ...extra });
const link = (prospect_id: string, session_id: string, id: number) => ({ prospect_id, session_id, id });

function seed(wonCount: number) {
  const won = Array.from({ length: wonCount }, (_, i) => deal(`w${i + 1}`, "won", i + 1));
  st.tables = {
    remote_prospects_current: [...won, deal("l1", "lost", 2), deal("l2", "lost", 3), deal("o1", "open", 1), deal("w-old", "won", 400)],
    remote_prospect_calls: [
      ...won.map((d, i) => link(d.id, `sw${i + 1}`, i + 1)),
      link("w1", "s-hidden", 50), // newer than sw1 but hidden from no-one
      link("w2", "s-unseen", 51), // the caller's client can't open it
      link("w3", "s-both", 52), // also on a lost deal
      link("l1", "s-both", 53),
      link("l1", "sl1", 54),
      link("l2", "sl2", 55),
      link("w-old", "s-old", 56),
    ],
    coaching_sessions: [
      ...won.map((_, i) => session(`sw${i + 1}`, i + 5)),
      session("s-hidden", 1),
      session("s-both", 1),
      session("sl1", 3),
      session("sl2", 4),
      session("s-old", 400),
    ],
  };
}

beforeEach(() => {
  seed(6);
  st.manager = { data: true, error: null };
  st.user = { userId: "u1", companyId: "co1" };
  st.hidden = new Set(["s-hidden"]);
  st.hiddenArgs = [];
  st.loaded = [];
  st.aiThrows = null;
  st.prompts = [];
  st.keys = [];
  st.held = new Set();
  st.writes = [];
  callerDb.rpc.mockClear();
  st.ai = { text: "" };
});

/** The C-number of a session in the AI's message (calls are numbered in the order given). */
function cOf(user: string, sessionId: string): number {
  const blocks = user.split("=== C").slice(1);
  const i = blocks.findIndex((b) => b.includes(`Words on ${sessionId} line`));
  return i + 1;
}

describe("POST /api/coach/remote/playbooks/draft", () => {
  it("exports the route's time limit as a literal equal to the run's", () => {
    expect(maxDuration).toBe(DRAFT_MAX_S);
  });

  it("is a 401 when signed out, before any read", async () => {
    st.user = null;
    expect((await post()).status).toBe(401);
    expect((await get()).status).toBe(401);
    expect(callerDb.rpc).not.toHaveBeenCalled();
  });

  it("refuses someone the playbook write's verdict refuses, with no read and no AI", async () => {
    st.manager = { data: false, error: null };
    const res = await post();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Only a manager or admin can draft the playbook.");
    expect(callerDb.rpc).toHaveBeenCalledWith("is_sales_coach_manager");
    expect(st.loaded).toEqual([]);
    expect(st.prompts).toEqual([]);
    expect((await get()).status).toBe(403);
  });

  it("a role check that fails is a 500, never a draft", async () => {
    st.manager = { data: null, error: { message: "boom" } };
    expect((await post()).status).toBe(500);
    expect(st.prompts).toEqual([]);
  });

  it("refuses too few won deals with the actual counts, and runs nothing", async () => {
    seed(3);
    const res = await post();
    expect(res.status).toBe(409);
    const j = await res.json();
    expect(j.tooFew).toBe(true);
    // w1 is read by its older sw1 (s-hidden left out), w3 by sw3 (s-both left out): 3 won deals, 2 lost.
    expect(j.sample).toEqual({ won: 3, lost: 2, calls: 5 });
    expect(j.error).toContain("at least 5 won deals");
    expect(j.error).toContain("there are 3 won deals");
    expect(j.error).toContain("2 lost deals");
    expect(st.keys).toEqual([]);
    expect(st.prompts).toEqual([]);
    const g = await (await get()).json();
    expect(g.canDraft).toBe(false);
    expect(g.tooFew).toBe(j.error);
  });

  it("never sends hidden calls, calls the caller can't open, or a call on both a won and a lost deal to the AI", async () => {
    st.ai = { text: JSON.stringify({ elements: [], failures: [] }) };
    await post();
    expect(st.hiddenArgs[0]!.viewer).toBe("00000000-0000-0000-0000-000000000000");
    expect(st.hiddenArgs[0]!.ids).toContain("s-hidden");
    expect(st.hiddenArgs[0]!.ids).not.toContain("s-both");
    const loaded = st.loaded.flat();
    for (const s of ["s-hidden", "s-unseen", "s-both", "s-old"]) expect(loaded).not.toContain(s);
    const user = st.prompts[0]!.user;
    for (const s of ["s-hidden", "s-unseen", "s-both", "s-old"]) expect(user).not.toContain(`Words on ${s}`);
    // w1 falls back to its own older call; every won deal is read once, newest first, and lost deals are marked.
    expect(user).toContain("Words on sw1 line 1");
    expect(user).toContain("· won deal ===");
    expect(user).toContain("· lost deal ===");
  });

  it("keeps only citations to real lines, drops uncited items, and counts won and lost deals from the cited calls", async () => {
    // A first run (its reply has no cited element, so no draft) shows how the route numbers the calls.
    st.ai = { text: JSON.stringify({ elements: [{ letter: "x", name: "y", question: "z", cites: [] }] }) };
    expect((await post()).status).toBe(502);
    const user = st.prompts[0]!.user;
    const [c1, c2, cl1] = [cOf(user, "sw1"), cOf(user, "sw2"), cOf(user, "sl1")];
    st.prompts = [];
    st.ai = {
      text: JSON.stringify({
        elements: [
          { letter: "eb", name: "Economic buyer", question: "Who signs?", established: "Reps asked who signs.", cites: [{ call: `C${c1}`, seq: 1 }, { call: `C${c2}`, seq: 2 }, { call: `C${cl1}`, seq: 3 }, { call: "C99", seq: 1 }, { call: `C${c1}`, seq: 999 }] },
          { letter: "B", name: "Budget", question: "Is there money?", established: "x", cites: [{ call: "C99", seq: 1 }] },
          { letter: "L", name: "Lost only", question: "Q?", established: "x", cites: [{ call: `C${cl1}`, seq: 1 }] },
        ],
        failures: [
          { text: "No date was set for a decision.", cites: [{ call: `C${cl1}`, seq: 2 }, { call: `C${c1}`, seq: 1 }] },
          { text: "Only won lines.", cites: [{ call: `C${c2}`, seq: 1 }] },
        ],
      }),
    };
    const res = await post();
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.sample).toEqual({ won: 6, lost: 2, calls: 8 });
    expect(j.draft.elements).toHaveLength(1);
    const el = j.draft.elements[0];
    expect(el).toMatchObject({ letter: "EB", name: "Economic buyer", question: "Who signs?", won: 2, lost: 1 });
    expect(el.cites).toEqual([
      { sessionId: "sw1", seq: 1, atMs: 1000 },
      { sessionId: "sw2", seq: 2, atMs: 2000 },
      { sessionId: "sl1", seq: 3, atMs: 3000 },
    ]);
    expect(j.draft.failures).toEqual([{ text: "No date was set for a decision.", lost: 1, cites: [{ sessionId: "sl1", seq: 2, atMs: 2000 }] }]);
    expect(st.writes).toEqual([]);
  });

  it("a call on two won deals is read once, and the second deal reads its own call", async () => {
    st.tables.remote_prospect_calls!.push(link("w2", "sw1", 60));
    st.ai = { text: JSON.stringify({ elements: [] }) };
    await post();
    const won = st.loaded[0]!;
    expect(new Set(won).size).toBe(won.length);
    expect(won).toContain("sw1");
    expect(won).toContain("sw2");
  });

  it("a claim another press holds is a 409 building, with no AI call", async () => {
    st.held.add("playbook-draft:u1");
    const res = await post();
    expect(res.status).toBe(409);
    expect((await res.json()).building).toBe(true);
    expect(st.prompts).toEqual([]);
  });

  it("an AI failure is a plain sentence and nothing is saved", async () => {
    st.aiThrows = new Error("socket hang up");
    const res = await post();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("Couldn't draft the playbook, and nothing was saved. Try again.");
    expect(st.writes).toEqual([]);
    st.aiThrows = new LlmError({ kind: "timeout", message: "slow", provider: "deepseek" });
    const r2 = await post();
    expect(r2.status).toBe(502);
    expect(typeof (await r2.json()).error).toBe("string");
  });

  it("an unusable reply is a 502 and nothing is shown as a draft", async () => {
    st.ai = { text: "not json" };
    const res = await post();
    expect(res.status).toBe(502);
    expect((await res.json()).draft).toBeUndefined();
  });

  it("a body that isn't a JSON object is a 400 before any read", async () => {
    expect((await post("null")).status).toBe(400);
    expect(callerDb.rpc).not.toHaveBeenCalled();
  });
});

describe("GET /api/coach/remote/playbooks/draft", () => {
  it("is free: the sample, no claim and no AI", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true });
    expect(st.keys).toEqual([]);
    expect(st.prompts).toEqual([]);
  });
});
