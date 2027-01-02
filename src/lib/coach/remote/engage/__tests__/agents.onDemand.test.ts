import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0507 (C-AI-24) — an agent action that runs an on-demand agent. Pinned: the instruction (and its document) is asked
 * over the deal's calls its owner may hear; the answer becomes a deal note written as the owner, without line numbers;
 * a retired agent, no calls, AI off and a failed note are each said; the same calls aren't asked twice; a test run
 * asks nothing.
 */
const st = vi.hoisted(() => ({
  od: { id: "od1", name: "Risks raised", instruction: "List every risk the customer raised.", reference_name: null as string | null, reference_text: null as string | null } as Record<string, unknown> | null,
  prior: [] as unknown[],
  noteFails: false,
  calls: [{ sessionId: "s1", startedAt: "2026-12-01T00:00:00Z", version: 1, lines: [] }, { sessionId: "s2", startedAt: "2026-12-02T00:00:00Z", version: 2, lines: [] }] as unknown[],
  ask: vi.fn(),
  answer: { ok: true, answer: "Budget is tight [1]. Timing too [2, 3].", citations: [], suppressed: false, chatId: null } as Record<string, unknown>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  justErased: false as boolean | null,
  noteErased: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async (_db: unknown, _id: string, opts: { maxCalls?: number }) => ({ calls: st.calls.slice(0, opts.maxCalls ?? 99), linked: st.calls.length })) }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../askCoach", () => ({ askCoach: (a: unknown) => (st.ask(a), Promise.resolve(st.answer)) }));
vi.mock("../../revenue/dealEraseWait", () => ({ dealCallJustErased: vi.fn(async () => st.justErased) }));
import { onDemandNote, runAgent } from "../agents";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: null } : table === "on_demand_agents" ? st.od : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "agent_runs" ? st.prior : [], error: null });
    q.insert = (row: Record<string, unknown>) => {
      st.inserts.push({ table, row });
      return Object.assign(Promise.resolve({ error: table === "subject_notes" && st.noteErased ? { message: "RSS: call erased — one of this deal's calls was just erased on request; write it again in a few minutes" } : table === "subject_notes" && st.noteFails ? { message: "boom" } : null }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent = { id: "a1", company_id: "co1", owner_id: "mgr", name: "Risks on every call", trigger: { kind: "call_linked" as const }, actions: [{ kind: "on_demand" as const, agent_id: "od1" }] };
const notes = () => st.inserts.filter((i) => i.table === "subject_notes").map((i) => i.row);
beforeEach(() => {
  st.od = { id: "od1", name: "Risks raised", instruction: "List every risk the customer raised.", reference_name: null, reference_text: null };
  st.prior = [];
  st.noteFails = false;
  st.justErased = false;
  st.noteErased = false;
  st.answer = { ok: true, answer: "Budget is tight [1]. Timing too [2, 3].", citations: [], suppressed: false, chatId: null };
  st.ask.mockClear();
  st.inserts = [];
});

describe("on_demand action (0507)", () => {
  it("asks the instruction over the deal's calls as the owner and keeps the answer as the owner's deal note", async () => {
    st.od = { ...st.od!, reference_name: "Price sheet", reference_text: "Floor price is list minus 15 percent." };
    const r = await runAgent(admin, agent, "d1", false);
    expect(st.ask.mock.calls[0]![0]).toMatchObject({ companyId: "co1", userId: "mgr", sessionIds: ["s1", "s2"], question: "List every risk the customer raised.", save: false, reference: { name: "Price sheet" } });
    expect(notes()).toEqual([{ company_id: "co1", subject: "deal", subject_id: "d1", action: "write", body: "Risks raised: Budget is tight. Timing too.", actor_id: "mgr" }]);
    expect(r.results[0]).toMatchObject({ kind: "on_demand", ok: true, detail: "Ran “Risks raised” and kept its answer as a note on the deal." });
    expect(r.results[0]!.basis).toMatch(/^od1\|/);
  });
  it("the same calls already asked by this agent: no second question, no second note", async () => {
    st.prior = [{ id: 1 }];
    const r = await runAgent(admin, agent, "d1", false);
    expect(st.ask).not.toHaveBeenCalled();
    expect(notes()).toEqual([]);
    expect(r.results[0]!.detail).toMatch(/Nothing new/);
  });
  it("refused or empty cases are said and write no note", async () => {
    st.od = null;
    expect((await runAgent(admin, agent, "d1", false)).results[0]).toMatchObject({ ok: false, detail: expect.stringMatching(/retired/) });
    st.od = { id: "od1", name: "Risks raised", instruction: "x".repeat(12), reference_name: null, reference_text: null };
    st.answer = { ok: true, answer: null, citations: [], suppressed: true, chatId: null };
    expect((await runAgent(admin, agent, "d1", false)).results[0]).toMatchObject({ ok: true, detail: expect.stringMatching(/AI is off/) });
    st.answer = { ok: false, status: 502, error: "x" };
    expect((await runAgent(admin, agent, "d1", false)).results[0]).toMatchObject({ ok: false, detail: "“Risks raised” couldn't answer." });
    expect(notes()).toEqual([]);
    st.answer = { ok: true, answer: "Fine.", citations: [], suppressed: false, chatId: null };
    const saved = st.calls;
    st.calls = [];
    expect((await runAgent(admin, agent, "d1", false)).results[0]).toMatchObject({ ok: true, detail: "No call transcripts yet; nothing to ask." });
    st.calls = saved;
    st.noteFails = true;
    expect((await runAgent(admin, agent, "d1", false)).results[0]).toMatchObject({ ok: false, detail: expect.stringMatching(/note couldn't be saved/) });
  });
  it("a test run asks nothing and says what it would do", async () => {
    const r = await runAgent(admin, agent, "d1", true);
    expect(st.ask).not.toHaveBeenCalled();
    expect(r.results[0]!.detail).toMatch(/Would run the on-demand agent/);
  });
  it("onDemandNote drops line numbers and keeps a note within 2000 characters", () => {
    expect(onDemandNote("A", "One [1], two [2,3] and [12].")).toBe("A: One, two and.");
    expect(onDemandNote("A", "y".repeat(3000))).toHaveLength(2000);
  });
});

describe("cross-exam round 73: a deal call erased in the last 15 minutes", () => {
  it("is checked before the AI is asked: nothing asked, no note, and it says when", async () => {
    st.justErased = true;
    const r = await runAgent(admin, agent, "d1", false);
    expect(st.ask).not.toHaveBeenCalled();
    expect(notes()).toEqual([]);
    expect(r.results[0]).toMatchObject({ kind: "on_demand", ok: false, detail: "A call of this deal was erased in the last 15 minutes; no note was kept." });
  });
  it("a failed check asks nothing", async () => {
    st.justErased = null;
    const r = await runAgent(admin, agent, "d1", false);
    expect(st.ask).not.toHaveBeenCalled();
    expect(r.results[0]).toMatchObject({ ok: false, detail: "Couldn't check the deal's calls; nothing was asked." });
  });
  it("an erasure that lands while the AI answers: the database refuses the note and it says so", async () => {
    st.noteErased = true;
    const r = await runAgent(admin, agent, "d1", false);
    expect(st.ask).toHaveBeenCalledTimes(1);
    expect(r.results[0]).toMatchObject({ ok: false, detail: "A call of this deal was erased in the last 15 minutes; no note was kept." });
  });
});
