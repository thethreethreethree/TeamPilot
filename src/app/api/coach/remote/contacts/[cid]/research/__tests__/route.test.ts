import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * /api/coach/remote/contacts/:cid/research (C-ACCT-12, internal-data version). Pinned:
 *   - GET is free: no AI, no claim; it gives the match, the counts and the record, read through the caller's client.
 *   - the match rule both ways (same title words match; one word more or different does not);
 *   - calls the caller's client can't open, calls hidden from no-one (phrase hide or private mark: the strict set), and
 *     the contact's own calls are never read for text;
 *   - POST runs one claimed run: a key another press holds is a 409 `building` with no AI call;
 *   - a record the caller can't open is left out and said; a failed read stops before any AI.
 */
const CID = "11111111-1111-4111-8111-111111111111";
type Row = Record<string, unknown>;
const st = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  hidden: new Set<string>(),
  hiddenArgs: [] as Array<{ ids: string[]; viewer: string }>,
  hiddenThrows: false,
  loaded: [] as string[][],
  ai: { text: "" } as { text: string; suppressed?: boolean },
  prompts: [] as Array<{ system: string; user: string }>,
  rec: { text: "Contact: Dana; title VP of Operations; account Acme." } as unknown,
  acc: { text: "Account: Acme. 1 deal you can see." } as unknown,
  recDb: [] as unknown[],
  keys: [] as string[],
  windows: [] as number[],
  aiThrows: null as unknown,
  held: new Set<string>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  NO_VIEWER: "00000000-0000-0000-0000-000000000000",
  hiddenFrom: vi.fn(async (_a: unknown, ids: string[], viewer: string) => {
    st.hiddenArgs.push({ ids, viewer });
    if (st.hiddenThrows) throw new Error("hidden check failed");
    return new Set(ids.filter((i) => st.hidden.has(i)));
  }),
}));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({
  loadCallsByIds: vi.fn(async (_db: unknown, ids: string[]) => {
    st.loaded.push(ids);
    return ids.map((id, i) => ({ sessionId: id, startedAt: "2026-12-01T00:00:00Z", version: 1, lines: [{ seq: i + 1, speaker: "customer", text: `Line on ${id}.`, atMs: 1000 }] }));
  }),
}));
vi.mock("@/lib/coach/remote/revenue/dealRecord", () => ({
  loadContactRecord: vi.fn(async (db: unknown) => (st.recDb.push(db), st.rec)),
  loadAccountRecord: vi.fn(async (db: unknown) => (st.recDb.push(db), st.acc)),
}));
vi.mock("@/lib/claude", () => ({
  personaResearchCoach: vi.fn(async (a: { systemPrompt: string; userMessage: string }) => {
    st.prompts.push({ system: a.systemPrompt, user: a.userMessage });
    if (st.aiThrows) throw st.aiThrows;
    return st.ai;
  }),
}));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string; maxDurationSeconds: number }, run: (c: string) => Promise<unknown>) => {
      st.keys.push(a.key);
      st.windows.push(a.maxDurationSeconds);
      if (st.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      return run("won");
    },
  };
});

// A small in-memory PostgREST: eq / neq / in / ilike / order / range / maybeSingle, over st.tables. RLS is the table's
// contents: a row the caller can't see is simply not there.
function q(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let from = 0;
  let to = Infinity;
  const rows = () => (st.tables[table] ?? []).filter((r) => filters.every((f) => f(r))).slice(from, to + 1);
  const b: Record<string, unknown> = {
    select: () => b,
    order: () => b,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
    neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
    in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b),
    ilike: (c: string, pat: string) => (filters.push((r) => String(r[c] ?? "").toLowerCase().includes(pat.replace(/%/g, "").toLowerCase())), b),
    range: (f: number, t: number) => ((from = f), (to = t), b),
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown) => res({ data: rows(), error: null }),
  };
  return b;
}
const callerDb = { from: q };
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));

import { GET, POST, maxDuration } from "../route";
import { PERSONA_MAX_S } from "@/lib/coach/remote/revenue/personaResearchRun";
import { LlmError } from "@/lib/llm/errors";
const P = { params: Promise.resolve({ cid: CID }) };
const get = () => GET(new NextRequest("http://x/api"), P);
const post = () => POST(new NextRequest("http://x/api", { method: "POST" }), P);
const session = (id: string, at: string, extra: Row = {}) => ({ id, started_at: at, context: "phone", session_kind: "sales", ...extra });
const link = (session_id: string, contact_id: string) => ({ session_id, contact_id, linked: true });

beforeEach(() => {
  st.tables = {
    contacts_current: [
      { id: CID, name: "Dana", title: "VP of Operations", account_id: "a1" },
      { id: "k1", name: "Ann", title: "Operations VP", account_id: "a2" }, // same words
      { id: "k2", name: "Bo", title: "Vice President, Operations", account_id: "a3" }, // same words through the alias
      { id: "k3", name: "Cy", title: "VP Sales Operations", account_id: "a4" }, // one word more: no
      { id: "k4", name: "Di", title: "Head of Operations", account_id: "a5" }, // one word different: no
    ],
    call_contacts_current: [link("s1", "k1"), link("s2", "k2"), link("s1", "k2"), link("s3", "k3"), link("s4", "k4"), link("s5", "k1"), link("s6", "k2"), link("s7", CID), link("s7", "k1"), link("s8", "k1")],
    coaching_sessions: [
      session("s1", "2026-12-05T10:00:00Z"),
      session("s2", "2026-12-01T10:00:00Z"),
      session("s3", "2026-12-09T10:00:00Z"),
      session("s4", "2026-12-09T10:00:00Z"),
      session("s5", "2026-11-01T10:00:00Z", { context: "in_person" }), // not a phone/video call
      session("s6", "2026-12-08T10:00:00Z"), // will be hidden from no-one
      session("s7", "2026-12-10T10:00:00Z"), // the contact's own call
      // s8 is not here: the caller's client can't open it.
    ],
  };
  st.hidden = new Set(["s6"]);
  st.hiddenArgs = [];
  st.hiddenThrows = false;
  st.windows = [];
  st.aiThrows = null;
  st.loaded = [];
  st.ai = { text: JSON.stringify({ priorities: [{ text: "People in this role asked about uptime.", cites: [{ call: "C1", seq: 1 }, { call: "C2", seq: 2 }] }], pains: [{ text: "Uncited.", cites: [] }] }) };
  st.prompts = [];
  st.rec = { text: "Contact: Dana; title VP of Operations; account Acme." };
  st.acc = { text: "Account: Acme. 1 deal you can see." };
  st.recDb = [];
  st.keys = [];
  st.held = new Set();
});

describe("GET: free, no AI", () => {
  it("gives the match, the counts and the record, read through the caller's client, with no AI and no claim", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ title: "VP of Operations", noTitle: false, people: 2, calls: 2 });
    expect(j.rule).toMatch(/Same job title words/);
    expect(j.record).toEqual({ contact: "Contact: Dana; title VP of Operations; account Acme.", contactLeftOut: false, account: "Account: Acme. 1 deal you can see.", accountLeftOut: false });
    expect(st.recDb).toEqual([callerDb, callerDb]);
    expect(st.prompts).toEqual([]);
    expect(st.keys).toEqual([]);
    expect(st.loaded).toEqual([]);
  });
  it("a record the caller can't open is left out and said; a failed read fails the whole read", async () => {
    st.rec = "hidden";
    st.acc = "hidden";
    const j = await (await get()).json();
    expect(j.record).toEqual({ contact: null, contactLeftOut: true, account: null, accountLeftOut: true });
    st.rec = "failed";
    expect((await get()).status).toBe(500);
    st.rec = { text: "x" };
    st.hiddenThrows = true;
    // The hidden-call check is part of the title scan (review round 46): a failed scan no longer hides the record. It
    // answers scanFailed with no counts, so the panel says the scan failed and still shows what the record holds.
    const failedScan = await get();
    expect(failedScan.status).toBe(200);
    expect(await failedScan.json()).toMatchObject({ scanFailed: true, people: null, calls: null, record: { contact: "x" } });
  });
  it("a contact with no title matches nobody and says so", async () => {
    st.tables.contacts_current![0] = { id: CID, name: "Dana", title: null, account_id: null };
    const j = await (await get()).json();
    expect(j).toMatchObject({ noTitle: true, people: 0, calls: 0 });
  });
});

describe("POST: one claimed run on a press", () => {
  it("reads the matched people's newest calls only: never one the caller can't open, one hidden from no-one, or the contact's own", async () => {
    const r = await post();
    expect(r.status).toBe(200);
    // s1 (k1, k2) and s2 (k2), newest first. s3/s4: titles that don't match. s5: in person. s6: hidden. s7: the contact's
    // own call. s8: not open to the caller.
    expect(st.loaded).toEqual([["s1", "s2"]]);
    // The hidden check is the strict set (no viewer's rights) over the matched calls other than the contact's own.
    expect(st.hiddenArgs).toEqual([{ ids: ["s1", "s2", "s5", "s6", "s8"], viewer: "00000000-0000-0000-0000-000000000000" }]);
    expect(st.prompts[0]!.user).toMatch(/^Job title these customers hold: VP of Operations\n\nCalls:\n=== C1/);
    expect(st.prompts[0]!.user).not.toContain("Dana");
    expect(st.prompts[0]!.user).not.toContain("s6");
    const j = await r.json();
    expect(j.research.priorities).toEqual([{ text: "People in this role asked about uptime.", cites: [{ sessionId: "s1", seq: 1, atMs: 1000 }, { sessionId: "s2", seq: 2, atMs: 1000 }], calls: 2, people: 2 }]);
    expect(j.research.pains).toEqual([]);
    expect(j.research.read).toEqual({ calls: 2, people: 2 });
  });
  it("holds a run claim keyed by ids and a hash: a second press while the first runs is a 409 building with no AI", async () => {
    expect((await post()).status).toBe(200);
    expect(st.keys).toHaveLength(1);
    expect(st.keys[0]).toMatch(new RegExp(`^persona:u1:${CID}:[0-9a-f]{32}$`));
    st.held.add(st.keys[0]!);
    st.prompts = [];
    const r = await post();
    expect(r.status).toBe(409);
    expect((await r.json()).building).toBe(true);
    expect(st.prompts).toEqual([]);
  });
  it("no title, no calls, a failed hidden check: each stops before any claim or AI", async () => {
    st.hiddenThrows = true;
    expect((await post()).status).toBe(500);
    st.hiddenThrows = false;
    st.hidden = new Set(["s1", "s2", "s6"]);
    const none = await post();
    expect(none.status).toBe(409);
    expect((await none.json()).error).toMatch(/no calls you can open/);
    st.tables.contacts_current![0] = { id: CID, name: "Dana", title: "  ", account_id: null };
    const untitled = await post();
    expect(untitled.status).toBe(409);
    expect((await untitled.json()).error).toMatch(/Add Dana's job title first/);
    expect(st.prompts).toEqual([]);
    expect(st.keys).toEqual([]);
  });
  // Review round 47: the server's window (PERSONA_MAX_S, the claim's stale window) is the route's maxDuration.
  it("claims the run for the route's own maxDuration", async () => {
    await post();
    expect(PERSONA_MAX_S).toBe(maxDuration);
    expect(st.windows).toEqual([maxDuration]);
  });
  // Review round 47: a model call that threw answered an empty 500, which the screen held as "may still be running".
  it("a model call that throws answers one sentence, never an empty 500", async () => {
    st.aiThrows = new LlmError({ kind: "timeout", message: "DeepSeek API error 504: upstream", provider: "deepseek", status: 504 });
    const t = await post();
    expect(t.status).toBe(502);
    expect(await t.json()).toEqual({ error: "The AI took too long to respond. Please try again.", kind: "timeout" });
    st.aiThrows = new LlmError({ kind: "rate_limit", message: "429", provider: "deepseek", status: 429 });
    expect((await post()).status).toBe(429);
    st.aiThrows = new LlmError({ kind: "auth", message: "DeepSeek API error 401: bad key", provider: "deepseek", status: 401 });
    const auth = await post();
    expect(auth.status).toBe(502);
    expect(JSON.stringify(await auth.json())).not.toContain("DeepSeek");
    st.aiThrows = new Error("boom");
    const other = await post();
    expect(other.status).toBe(500);
    expect((await other.json()).error).toBe("Couldn't run the research, and nothing was kept. Try again.");
    st.aiThrows = null;
  });
  it("suppressed → 409; an unusable reply → 502; an unknown contact → 404", async () => {
    st.ai = { text: "", suppressed: true };
    expect((await post()).status).toBe(409);
    st.ai = { text: JSON.stringify({ priorities: [{ text: "x", cites: [] }], pains: [] }) };
    expect((await post()).status).toBe(502);
    st.tables.contacts_current = [];
    expect((await post()).status).toBe(404);
  });
});
