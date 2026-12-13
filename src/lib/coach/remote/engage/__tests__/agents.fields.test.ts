import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The "fields" agent action (0471; C-AI-09 with C-AI-20). Pinned: it reads the deal's calls with the owner's hidden
 * calls left out, runs the panel's fill as the owner pinned to the company, and says each outcome; a test run fills
 * nothing.
 */
const st = vi.hoisted(() => ({ dc: { linked: true, calls: [{ sessionId: "s1", startedAt: "x", version: 3, lines: [] }] } as unknown, fill: { found: 2, of: 3, calls: 1 } as unknown, args: null as unknown, excludeUsed: false, prior: [] as unknown[], priorErr: null as unknown, contains: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async (_db: unknown, _id: string, o: { exclude?: unknown }) => ((st.excludeUsed = typeof o?.exclude === "function"), st.dc)) }));
// The real runner asks `unchanged` (with the list's id) before the AI; the mock does the same.
vi.mock("../../revenue/aiFieldsRun", () => ({
  fillAiFields: vi.fn(async (_db: unknown, a: { unchanged?: (id: string) => Promise<boolean> }) => ((st.args = a), a.unchanged && (await a.unchanged("set1")) ? "unchanged" : st.fill)),
}));
import { runAgent } from "../agents";

const admin = {
  from: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "order"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: null }, error: null });
    q.contains = (_c: string, v: unknown) => (st.contains.push(v), Object.assign({}, q, { limit: async () => ({ data: st.priorErr ? null : st.prior, error: st.priorErr }) }));
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    q.insert = () => Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent = { id: "a1", company_id: "co1", owner_id: "mgr", name: "Fill", trigger: { kind: "call_linked" as const }, actions: [{ kind: "fields" as const }] };
beforeEach(() => {
  st.dc = { linked: true, calls: [{ sessionId: "s1", startedAt: "x", version: 3, lines: [] }] };
  st.fill = { found: 2, of: 3, calls: 1 };
  st.args = null;
  st.excludeUsed = false;
  st.prior = [];
  st.priorErr = null;
  st.contains = [];
});

describe("agent fields action", () => {
  it("fills as the owner, pinned to the company, over the calls the owner may hear", async () => {
    const r = await runAgent(admin, agent, "d1", false);
    expect(st.excludeUsed).toBe(true);
    expect(st.args).toMatchObject({ companyId: "co1", prospectId: "d1", actorId: "mgr" });
    expect(r.results[0]).toEqual({ kind: "fields", ok: true, detail: "Filled the AI fields: answers for 2 of 3 fields.", basis: "set1|s1:3" });
  });
  it.each([
    ["no_fields", true, /no AI fields yet/],
    ["suppressed", true, /AI is off/],
    ["failed", false, /couldn't be filled/],
    ["unusable", false, /couldn't be filled/],
  ])("%s is said", async (res, ok, why) => {
    st.fill = res;
    const r = await runAgent(admin, agent, "d1", false);
    expect(r.results[0]!.ok).toBe(ok);
    expect(r.results[0]!.detail).toMatch(why);
  });
  it("no transcripts: nothing to read; a test run fills nothing", async () => {
    st.dc = { linked: true, calls: [] };
    expect((await runAgent(admin, agent, "d1", false)).results[0]!.detail).toMatch(/nothing to read/);
    st.dc = { linked: true, calls: [{ sessionId: "s1", startedAt: "x", lines: [] }] };
    const t = await runAgent(admin, agent, "d1", true);
    expect(st.args).toBeNull();
    expect(t.results[0]!.detail).toBe("Would fill the AI fields from the deal's calls.");
  });
  it("C-AI-27: this agent's own earlier read of the same calls and list skips the AI; new calls or a failed lookup read", async () => {
    st.prior = [{ id: 9 }];
    const r = await runAgent(admin, agent, "d1", false);
    // A JSON string: supabase-js would turn an array into a Postgres array literal, which a jsonb column refuses.
    expect(st.contains[0]).toBe(JSON.stringify([{ kind: "fields", ok: true, basis: "set1|s1:3" }]));
    expect(r.results[0]).toEqual({ kind: "fields", ok: true, detail: "Nothing new on the deal's calls since this agent last read them; the AI wasn't asked again.", basis: "set1|s1:3" });
    st.prior = [];
    expect((await runAgent(admin, agent, "d1", false)).results[0]!.detail).toMatch(/^Filled/);
    st.priorErr = { message: "boom" };
    expect((await runAgent(admin, agent, "d1", false)).results[0]!.detail).toMatch(/^Filled/);
  });
});
