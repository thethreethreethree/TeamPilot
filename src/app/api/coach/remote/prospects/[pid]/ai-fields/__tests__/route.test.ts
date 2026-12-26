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
 * /api/coach/remote/prospects/:pid/ai-fields (0470; C-AI-09). Pinned: a person's value is stored in the field's type
 * through the caller's client (a choice off the list or a value that doesn't fit is a 400); the replay decides what a
 * value may do (validate needs a set value); a field off the list is a 400; the policy's refusal is a 403 in words;
 * fill reads the deal's calls through the caller's client and maps every run result; an AI answer citing a call
 * hidden from the reader is left out; a failed read is a 500, never an empty list.
 */
const st = vi.hoisted(() => ({
  deal: { id: "d1", rep_id: "rep-1", company_id: "co1" } as unknown,
  set: { fields: [{ id: "budget", name: "Budget", question: "q", type: "yes_no" }, { id: "size", name: "Size", question: "q", type: "choice", options: ["Small", "Large"] }] } as unknown,
  setError: null as unknown,
  events: [] as unknown[] | null,
  hidden: new Set<string>(),
  inserts: [] as unknown[],
  insertError: null as { code?: string; message: string } | null,
  dc: { linked: true, calls: [{ sessionId: "s1", startedAt: "x", lines: [] }] } as unknown,
  fill: { found: 1, of: 2, calls: 1 } as unknown,
  fillArgs: null as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1", isAdmin: false })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => ({ admin: true })) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/coach/remote/revenue/dealCalls", () => ({ loadDealCalls: vi.fn(async () => st.dc) }));
vi.mock("@/lib/coach/remote/revenue/aiFieldsRun", () => ({
  readFieldEvents: vi.fn(async () => st.events),
  fillAiFields: vi.fn(async (_db: unknown, a: unknown) => ((st.fillArgs = a), st.fill)),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
      q.maybeSingle = async () => (table === "remote_prospects_current" ? { data: st.deal, error: null } : table === "deal_ai_fields_current" ? { data: st.setError ? null : st.set, error: st.setError } : { data: null, error: null });
      q.insert = async (row: unknown) => (st.inserts.push(row), { error: st.insertError });
      return q;
    },
    rpc: async () => ({ data: false, error: null }),
  }),
}));
vi.mock("@/lib/coach/remote/engage/agents", async (orig) => ({ changeFireKey: (await orig<typeof import("@/lib/coach/remote/engage/agents")>()).changeFireKey, runAgentsForFieldChanged: vi.fn(async () => {}) }));
// after() runs its callback straight away here, so the agents it starts are observable.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn() }));
import { runAgentsForFieldChanged } from "@/lib/coach/remote/engage/agents";
import { GET, POST } from "../route";
import { fillAiFields } from "@/lib/coach/remote/revenue/aiFieldsRun";

const PID = "11111111-1111-4111-8111-111111111111";
const req = (method: string, body?: unknown) => new Request(`http://x/api/coach/remote/prospects/${PID}/ai-fields`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) }) as never;
const ctx = { params: Promise.resolve({ pid: PID }) };
const post = (b: unknown) => POST(req("POST", b), ctx);
const ev = (field_id: string, field_type: string, action: string, value: unknown = null, cites: unknown = null) => ({ fieldId: field_id, fieldType: field_type, action, value, cites, actorId: "rep-1", at: "x" });
beforeEach(() => {
  st.deal = { id: "d1", rep_id: "rep-1", company_id: "co1" };
  st.set = { fields: [{ id: "budget", name: "Budget", question: "q", type: "yes_no" }, { id: "size", name: "Size", question: "q", type: "choice", options: ["Small", "Large"] }] };
  st.setError = null;
  st.events = [];
  st.hidden = new Set();
  st.inserts = [];
  st.insertError = null;
  st.dc = { linked: true, calls: [{ sessionId: "s1", startedAt: "x", lines: [] }] };
  st.fill = { found: 1, of: 2, calls: 1 };
  st.fillArgs = null;
  vi.mocked(runAgentsForFieldChanged).mockClear();
});

describe("deal AI fields", () => {
  it("GET: the fields, each value, and the validate button for the deal's rep; a hidden call's answer is left out", async () => {
    st.events = [ev("budget", "yes_no", "ai_suggest", { yes: true }, [{ sessionId: "hid", seq: 1 }]), ev("size", "choice", "write", { choice: "Large" })];
    st.hidden = new Set(["hid"]);
    const j = await (await GET(req("GET"), ctx)).json();
    expect(j.canValidate).toBe(true);
    expect(j.values[0]).toMatchObject({ fieldId: "budget", state: "ai_found", ai: null });
    expect(j.values[1]).toMatchObject({ fieldId: "size", state: "noted", value: { choice: "Large" } });
  });
  it("GET: a failed read is a 500; before 0470 it says unavailable", async () => {
    st.events = null;
    expect((await GET(req("GET"), ctx)).status).toBe(500);
    st.events = [];
    st.setError = { code: "42P01", message: "missing" };
    expect(await (await GET(req("GET"), ctx)).json()).toEqual({ available: false });
  });
  it("write: stored in the field's type, through the caller's client", async () => {
    expect((await post({ action: "write", fieldId: "size", value: "large" })).status).toBe(200);
    expect(st.inserts).toEqual([{ company_id: "co1", prospect_id: PID, field_id: "size", field_type: "choice", action: "write", value: { choice: "Large" }, actor_id: "rep-1" }]);
  });
  it("write: a choice off the list or a value that doesn't fit is a 400; a field off the list is a 400", async () => {
    expect((await post({ action: "write", fieldId: "size", value: "Medium" })).status).toBe(400);
    expect((await post({ action: "write", fieldId: "budget", value: "perhaps" })).status).toBe(400);
    expect((await post({ action: "write", fieldId: "gone", value: "x" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("validate needs a set value (409); the policy's refusal is a 403", async () => {
    expect((await post({ action: "validate", fieldId: "budget" })).status).toBe(409);
    st.events = [ev("budget", "yes_no", "write", { yes: true })];
    st.insertError = { code: "42501", message: "rls" };
    const r = await post({ action: "validate", fieldId: "budget" });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/rep or their manager/);
    // A write the policy refuses is a field that changed: said with the verdict the panel reads again on.
    const w = await post({ action: "write", fieldId: "budget", value: false });
    expect(w.status).toBe(403);
    expect(await w.json()).toEqual({ error: "That field changed since you opened it.", changed: true });
  });
  it("fill: runs on the calls the caller can open and maps every result", async () => {
    expect(await (await post({ action: "fill" })).json()).toEqual({ ok: true, found: 1, of: 2, calls: 1 });
    expect(st.fillArgs).toMatchObject({ companyId: "co1", prospectId: PID, actorId: "rep-1" });
    for (const [res, code] of [["suppressed", 409], ["unusable", 502], ["no_fields", 409], ["failed", 500]] as const) {
      st.fill = res;
      expect((await post({ action: "fill" })).status).toBe(code);
    }
    st.dc = { linked: false, calls: [] };
    expect((await post({ action: "fill" })).status).toBe(409);
    st.dc = "failed";
    expect((await post({ action: "fill" })).status).toBe(500);
  });
  it("no list yet: GET says so; a write is a 409", async () => {
    st.set = null;
    expect(await (await GET(req("GET"), ctx)).json()).toEqual({ available: true, fields: null, values: [] });
    expect((await post({ action: "write", fieldId: "budget", value: true })).status).toBe(409);
  });
});

describe("0550 (C-AI-19): a person's change runs the agents watching the field", () => {
  it("a new value runs them for that field, once", async () => {
    expect((await post({ action: "write", fieldId: "size", value: "Large" })).status).toBe(200);
    expect(runAgentsForFieldChanged).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runAgentsForFieldChanged).mock.calls[0]![1]).toEqual({ companyId: "co1", prospectId: PID, field: "custom", fieldId: "size", fireKey: expect.stringMatching(new RegExp(`^change:${PID}:field:size:\\d+:`)) });
  });
  it("saving the same value again runs nothing", async () => {
    st.events = [ev("size", "choice", "write", { choice: "Large" })];
    expect((await post({ action: "write", fieldId: "size", value: "Large" })).status).toBe(200);
    expect(runAgentsForFieldChanged).not.toHaveBeenCalled();
  });
  it("clearing a set value runs them; validating doesn't", async () => {
    st.events = [ev("size", "choice", "write", { choice: "Large" })];
    expect((await post({ action: "validate", fieldId: "size" })).status).toBe(200);
    expect(runAgentsForFieldChanged).not.toHaveBeenCalled();
    expect((await post({ action: "clear", fieldId: "size" })).status).toBe(200);
    expect(runAgentsForFieldChanged).toHaveBeenCalledTimes(1);
  });
  it("the AI's fill runs nothing, so an agent that fills fields can't wake itself", async () => {
    expect((await post({ action: "fill" })).status).toBe(200);
    expect(runAgentsForFieldChanged).not.toHaveBeenCalled();
  });
  it("a refused write runs nothing", async () => {
    st.insertError = { code: "42501", message: "denied" };
    expect((await post({ action: "write", fieldId: "size", value: "Large" })).status).toBe(403);
    expect(runAgentsForFieldChanged).not.toHaveBeenCalled();
  });
});

describe("a second fill while the first is reading (sweep 2026-12-26)", () => {
  it("is a 409 building, and the fill runs once; a write is never held", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(fillAiFields).mockClear();
    vi.mocked(fillAiFields).mockImplementationOnce(async () => {
      await gate;
      return st.fill as never;
    });
    const first = post({ action: "fill" });
    await vi.waitFor(() => expect(fillAiFields).toHaveBeenCalledTimes(1));
    const second = await post({ action: "fill" });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    // A person's value is not a paid run: it is saved while the fill is still reading.
    expect((await post({ action: "write", fieldId: "size", value: "Large" })).status).toBe(200);
    release();
    expect((await first).status).toBe(200);
    expect(fillAiFields).toHaveBeenCalledTimes(1);
    expect(claim.keys).toContain(`ai_fields:${PID}`);
  });
});
