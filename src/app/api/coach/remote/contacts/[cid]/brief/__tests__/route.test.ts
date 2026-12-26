import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/contacts/:cid/brief (Gong gap C-AI-02; founder picker 2026-12-12 "Fresh each time"). Pinned: the
 * contact is opened through the caller's client first (unknown → 404, no AI); the brief reads the contact's newest
 * phone/video sales calls only; the person is named to the model; a point with no line is dropped; nothing is ever
 * written; no calls / no transcripts / suppressed / unusable say so.
 * Gong builder 5: the contact's record is read through the caller's client and given beside the calls as a labeled
 * CONTACT RECORD; a point may cite a record line; a record the caller can't open is left out and said; a failed record
 * read stops before any AI. The run holds a claim: a key another press holds is a 409 `building` with no AI call.
 */
const st = vi.hoisted(() => ({
  contact: { id: "c1", name: "Dana Diaz", title: "CFO" } as unknown,
  links: [{ session_id: "s1" }, { session_id: "s2" }, { session_id: "s3" }] as Array<{ session_id: string }>,
  sessions: [
    { id: "s1", started_at: "2026-11-20T10:00:00Z", context: "phone", session_kind: "sales" },
    { id: "s2", started_at: "2026-12-01T10:00:00Z", context: "video", session_kind: "sales" },
    { id: "s3", started_at: "2026-12-05T10:00:00Z", context: "in_person", session_kind: "sales" },
  ] as unknown[],
  calls: [{ sessionId: "s2", startedAt: "2026-12-01T10:00:00Z", version: 1, lines: [{ seq: 1, speaker: "customer", text: "I sign off on budget.", atMs: 1000 }] }] as unknown,
  loaded: [] as string[][],
  ai: { text: "" } as { text: string; suppressed?: boolean },
  prompts: [] as string[],
  writes: 0,
  rec: { text: "Contact: Dana Diaz; title CFO; account Acme.\n\nDeals they are on that you can see (1):\n- Roof: their role Champion; stage Demo (open); amount 5,000; close date not set" } as unknown,
  recDb: [] as unknown[],
  keys: [] as string[],
  aiThrows: null as unknown,
  held: new Set<string>(),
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
vi.mock("@/lib/coach/remote/revenue/dealRecord", () => ({ loadContactRecord: vi.fn(async (db: unknown) => (st.recDb.push(db), st.rec)) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({ loadCallsByIds: vi.fn(async (_db: unknown, ids: string[]) => (st.loaded.push(ids), st.calls)) }));
vi.mock("@/lib/claude", () => ({
  contactBriefCoach: vi.fn(async (a: { userMessage: string }) => {
    st.prompts.push(a.userMessage);
    if (st.aiThrows) throw st.aiThrows;
    return st.ai;
  }),
}));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "in"]) b[m] = () => b;
  b.maybeSingle = async () => ({ data: table === "contacts_current" ? st.contact : null, error: null });
  b.then = (res: (v: unknown) => unknown) => res({ data: table === "call_contacts_current" ? st.links : table === "coaching_sessions" ? st.sessions : [], error: null });
  for (const m of ["insert", "update", "upsert", "delete"]) b[m] = () => { st.writes++; return b; };
  return b;
};
const callerDb = { from: q };
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => callerDb }));

import { NextRequest } from "next/server";
import { POST } from "../route";
import { LlmError } from "@/lib/llm/errors";
const P = { params: Promise.resolve({ cid: "11111111-1111-4111-8111-111111111111" }) };
const run = () => POST(new NextRequest("http://x/api", { method: "POST" }), P);
const good = JSON.stringify({ standing: "Signs off on budget.", happened: [{ text: "Owns the budget.", cites: [{ call: 1, seq: 1 }] }, { text: "Uncited.", cites: [] }], risks: [], next: [] });
beforeEach(() => {
  st.contact = { id: "c1", name: "Dana Diaz", title: "CFO" };
  st.links = [{ session_id: "s1" }, { session_id: "s2" }, { session_id: "s3" }];
  st.calls = [{ sessionId: "s2", startedAt: "2026-12-01T10:00:00Z", version: 1, lines: [{ seq: 1, speaker: "customer", text: "I sign off on budget.", atMs: 1000 }] }];
  st.loaded = [];
  st.ai = { text: good };
  st.prompts = [];
  st.writes = 0;
  st.rec = { text: "Contact: Dana Diaz; title CFO; account Acme.\n\nDeals they are on that you can see (1):\n- Roof: their role Champion; stage Demo (open); amount 5,000; close date not set" };
  st.recDb = [];
  st.keys = [];
  st.aiThrows = null;
  st.held = new Set();
});

describe("the contact brief", () => {
  // Review round 47: a model call that threw answered an empty 500, which the screen held as "may still be running".
  it("a model call that throws answers one sentence, never an empty 500", async () => {
    st.aiThrows = new LlmError({ kind: "server", message: "DeepSeek API error 503: down", provider: "deepseek", status: 503 });
    const t = await run();
    expect(t.status).toBe(502);
    expect(await t.json()).toEqual({ error: "The AI service couldn't be reached. Please try again in a moment.", kind: "server" });
    st.aiThrows = new LlmError({ kind: "rate_limit", message: "429", provider: "deepseek", status: 429 });
    expect((await run()).status).toBe(429);
    st.aiThrows = new LlmError({ kind: "auth", message: "401", provider: "deepseek", status: 401 });
    expect((await run()).status).toBe(502);
    st.aiThrows = new Error("boom");
    const other = await run();
    expect(other.status).toBe(500);
    expect((await other.json()).error).toBe("Couldn't write the brief, and nothing was kept. Try again.");
    expect(st.writes).toBe(0);
  });
  it("allowed: reads the newest phone/video calls, names the person, keeps only cited points, stores nothing", async () => {
    const r = await run();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.brief.happened.map((p: { text: string }) => p.text)).toEqual(["Owns the budget."]);
    expect(st.loaded).toEqual([["s2", "s1"]]); // newest first; the in-person call is left out
    expect(st.prompts[0]).toMatch(/^The person: Dana Diaz, CFO/);
    expect(st.writes).toBe(0);
  });
  it("refused: a contact the caller can't open is a 404, and no AI runs", async () => {
    st.contact = null;
    expect((await run()).status).toBe(404);
    expect(st.prompts).toEqual([]);
  });
  it("no linked call, or no transcript, is a 409 that says so — no AI", async () => {
    st.links = [];
    expect((await run()).status).toBe(409);
    st.links = [{ session_id: "s1" }];
    st.calls = [];
    const r = await run();
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/no transcripts/);
    expect(st.prompts).toEqual([]);
  });
  it("suppressed → 409; an unusable reply → 502; neither writes", async () => {
    st.ai = { text: "", suppressed: true };
    expect((await run()).status).toBe(409);
    st.ai = { text: "not json" };
    expect((await run()).status).toBe(502);
    expect(st.writes).toBe(0);
  });
  it("reads the contact's record through the caller's client, labeled beside the calls; a point may cite a record line", async () => {
    st.ai = { text: JSON.stringify({ standing: "Champion on Roof.", happened: [{ text: "Owns the budget.", cites: [{ call: 1, seq: 1 }] }, { text: "Record only.", cites: [{ record: "R2" }] }], risks: [{ text: "One deal only.", cites: [{ record: "R2" }] }], next: [] }) };
    const r = await run();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(st.recDb).toEqual([callerDb]);
    expect(st.prompts[0]).toMatch(/\n\nCONTACT RECORD \(cite a line by its R number\):\n\[R1\] Contact: Dana Diaz/);
    expect(st.prompts[0]).toContain("[R2] - Roof: their role Champion");
    expect(j.recordIncluded).toBe(true);
    // What they care about rests on their words: a record-only point there is dropped; a risk may rest on the record.
    expect(j.brief.happened.map((p: { text: string }) => p.text)).toEqual(["Owns the budget."]);
    expect(j.brief.risks[0].cites).toEqual([{ record: 2, text: "Roof: their role Champion; stage Demo (open); amount 5,000; close date not set" }]);
  });
  it("a record the caller can't open is left out and said; a failed record read stops before any AI", async () => {
    st.rec = "hidden";
    const r = await run();
    expect(r.status).toBe(200);
    expect((await r.json()).recordIncluded).toBe(false);
    expect(st.prompts[0]).toContain("CONTACT RECORD: not included (it isn't open to the person asking).");
    expect(st.prompts[0]).not.toContain("[R1]");
    st.prompts = [];
    st.rec = "failed";
    const f = await run();
    expect(f.status).toBe(500);
    expect((await f.json()).error).toMatch(/record/);
    expect(st.prompts).toEqual([]);
  });
  it("holds a run claim keyed by the asker and the contact: a second press while the first runs is a 409 building, no AI", async () => {
    expect((await run()).status).toBe(200);
    expect(st.keys).toEqual(["contact-brief:u1:11111111-1111-4111-8111-111111111111"]);
    st.held.add(st.keys[0]!);
    st.prompts = [];
    const r = await run();
    expect(r.status).toBe(409);
    expect((await r.json()).building).toBe(true);
    expect(st.prompts).toEqual([]);
  });
});
