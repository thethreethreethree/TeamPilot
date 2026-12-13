import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The "fields" agent action (0471; C-AI-09 with C-AI-20). Pinned: it reads the deal's calls with the owner's hidden
 * calls left out, runs the panel's fill as the owner pinned to the company, and says each outcome; a test run fills
 * nothing.
 */
const st = vi.hoisted(() => ({ dc: { linked: true, calls: [{ sessionId: "s1", startedAt: "x", lines: [] }] } as unknown, fill: { found: 2, of: 3, calls: 1 } as unknown, args: null as unknown, excludeUsed: false }));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async (_db: unknown, _id: string, o: { exclude?: unknown }) => ((st.excludeUsed = typeof o?.exclude === "function"), st.dc)) }));
vi.mock("../../revenue/aiFieldsRun", () => ({ fillAiFields: vi.fn(async (_db: unknown, a: unknown) => ((st.args = a), st.fill)) }));
import { runAgent } from "../agents";

const admin = {
  from: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "order"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: null }, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: [], error: null });
    q.insert = () => Object.assign(Promise.resolve({ error: null }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const agent = { id: "a1", company_id: "co1", owner_id: "mgr", name: "Fill", trigger: { kind: "call_linked" as const }, actions: [{ kind: "fields" as const }] };
beforeEach(() => {
  st.dc = { linked: true, calls: [{ sessionId: "s1", startedAt: "x", lines: [] }] };
  st.fill = { found: 2, of: 3, calls: 1 };
  st.args = null;
  st.excludeUsed = false;
});

describe("agent fields action", () => {
  it("fills as the owner, pinned to the company, over the calls the owner may hear", async () => {
    const r = await runAgent(admin, agent, "d1", false);
    expect(st.excludeUsed).toBe(true);
    expect(st.args).toMatchObject({ companyId: "co1", prospectId: "d1", actorId: "mgr" });
    expect(r.results[0]).toEqual({ kind: "fields", ok: true, detail: "Filled the AI fields: answers for 2 of 3 fields." });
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
});
