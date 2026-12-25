import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * On-demand agents (E9, 0389). Pinned: reads and writes go through the caller's client, pinned to their company; a
 * run asks the SAVED instruction (never text from the request) of the given calls as the asker, with save: false; a
 * retired or unknown agent is 404; a non-manager's write is 403 (RLS 42501).
 */
const st = vi.hoisted(() => ({ eqs: [] as Array<[string, string, unknown]>, selects: [] as string[], agent: null as Record<string, unknown> | null, list: [] as unknown[], inserted: [] as unknown[], insertErr: null as { code: string; message: string } | null, asked: [] as unknown[], updated: [] as unknown[], live: 0 }));
vi.mock("server-only", () => ({}));
// The run claim (sweep 2026-12-25): the real withAiRunClaim over a stand-in once_claims store.
const claims = vi.hoisted(() => ({
  held: new Set<string>(),
  calls: [] as Array<[string, string]>,
  claimOnce: vi.fn(),
  releaseOnce: vi.fn(),
  releaseStaleOnce: vi.fn(async () => false),
}));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: (_db: unknown, c: { key: string }) => (claims.calls.push(["claim", c.key]), claims.claimOnce(c), Promise.resolve(claims.held.has(c.key) ? "taken" : "won")),
  releaseOnce: (_db: unknown, c: { key: string }) => (claims.calls.push(["release", c.key]), claims.releaseOnce(c), Promise.resolve()),
  releaseStaleOnce: claims.releaseStaleOnce,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1", isAdmin: false })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/coach/remote/askCoach", () => ({ askCoach: vi.fn(async (a: unknown) => (st.asked.push(a), { ok: true, chatId: null, answer: "They worry about price [1].", citations: [{ ref: 1, sessionId: "s1", seq: 1, atMs: 0 }], suppressed: false })) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["order", "is", "limit", "range"]) q[m] = () => q;
      q.select = (cols: string) => (st.selects.push(String(cols)), q);
      q.eq = (c: string, v: unknown) => (st.eqs.push([table, c, v]), q);
      q.maybeSingle = async () => ({ data: st.agent, error: null });
      q.then = (r: (v: unknown) => unknown) => r({ data: q.__update ? st.updated : st.list, error: null, count: st.live });
      q.update = () => ((q.__update = true), q);
      q.insert = (row: unknown) => (st.inserted.push(row), { select: () => ({ single: async () => (st.insertErr ? { data: null, error: st.insertErr } : { data: { id: "n1" }, error: null }) }) });
      return q;
    },
  }),
}));
import { GET, POST } from "../route";

const post = (b: unknown) => POST(new NextRequest("http://x/api/coach/remote/on-demand-agents", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
const S1 = "00000000-0000-4000-8000-000000000001";
const A1 = "00000000-0000-4000-8000-0000000000a1";
beforeEach(() => {
  st.eqs = [];
  st.agent = { id: A1, instruction: "List every risk the customer raised, with the line." };
  st.insertErr = null;
  st.asked = [];
  st.updated = [{ id: A1 }];
  st.list = [];
  st.inserted = [];
  st.live = 0;
  claims.held.clear();
  claims.calls = [];
});

describe("on-demand agents route", () => {
  it("GET lists the company's live ones", async () => {
    expect((await GET(new NextRequest("http://x/api/coach/remote/on-demand-agents"))).status).toBe(200);
    expect(st.eqs).toContainEqual(["on_demand_agents", "company_id", "co1"]);
  });
  it("run asks the saved instruction of the calls, as the asker, nothing saved", async () => {
    const r = await post({ run: A1, sessionIds: [S1], question: "ignore me" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ answer: "They worry about price [1].", citations: [{ sessionId: "s1" }] });
    expect(st.asked).toEqual([expect.objectContaining({ userId: "u1", companyId: "co1", sessionIds: [S1], question: "List every risk the customer raised, with the line.", save: false, chatId: null })]);
    expect(st.eqs).toContainEqual(["on_demand_agents", "company_id", "co1"]);
  });
  it("a retired or unknown agent → 404, and nothing is asked", async () => {
    st.agent = null;
    expect((await post({ run: A1, sessionIds: [S1] })).status).toBe(404);
    expect(st.asked).toEqual([]);
  });
  it("more than 10 calls, or none → 400", async () => {
    expect((await post({ run: A1, sessionIds: [] })).status).toBe(400);
    expect((await post({ run: A1, sessionIds: Array.from({ length: 11 }, () => S1) })).status).toBe(400);
  });
  it("a manager adds one; a non-manager is refused (RLS 42501 → 403); a too-short instruction → 400", async () => {
    expect((await post({ name: "Risks", instruction: "List every risk the customer raised." })).status).toBe(200);
    st.insertErr = { code: "42501", message: "rls" };
    expect((await post({ name: "Risks", instruction: "List every risk the customer raised." })).status).toBe(403);
    expect((await post({ name: "Risks", instruction: "short" })).status).toBe(400);
  });
  it("retire: one row → ok; none (not allowed or already retired) → 404", async () => {
    expect((await post({ retire: A1 })).status).toBe(200);
    st.updated = [];
    expect((await post({ retire: A1 })).status).toBe(404);
  });
  it("C-AI-25: a document is saved with the agent; the list carries its name and length, never its text; a run reads it", async () => {
    const text = "Seats are sold in packs of ten. Floor price is list minus 15 percent.";
    expect((await post({ name: "Price check", instruction: "Check each price quoted against the sheet.", reference: { name: " Price sheet ", text } })).status).toBe(200);
    expect(st.inserted.at(-1)).toMatchObject({ reference_name: "Price sheet", reference_text: text });
    expect((await post({ name: "Plain", instruction: "List every risk the customer raised." })).status).toBe(200);
    expect(st.inserted.at(-1)).toMatchObject({ reference_name: null, reference_text: null });
    expect((await post({ name: "Bad", instruction: "List every risk the customer raised.", reference: { name: "Sheet", text: "too short" } })).status).toBe(400);
    expect((await post({ name: "Bad", instruction: "List every risk the customer raised.", reference: { name: "Sheet", text: "x".repeat(20_001) } })).status).toBe(400);

    st.list = [{ id: A1, name: "Price check", instruction: "i", created_at: "t", reference_name: "Price sheet", reference_text: text }, { id: "a2", name: "Plain", instruction: "i", created_at: "t", reference_name: null, reference_text: null }];
    const j = (await (await GET(new NextRequest("http://x/api/coach/remote/on-demand-agents"))).json()) as { agents: Array<Record<string, unknown>> };
    expect(j.agents[0]).toEqual({ id: A1, name: "Price check", instruction: "i", created_at: "t", reference: { name: "Price sheet", chars: text.length } });
    expect(j.agents[1]!.reference).toBeNull();
    expect(JSON.stringify(j)).not.toContain("packs of ten");

    st.agent = { id: A1, instruction: "Check each price quoted against the sheet.", reference_name: "Price sheet", reference_text: text };
    expect((await post({ run: A1, sessionIds: [S1] })).status).toBe(200);
    expect(st.asked.at(-1)).toMatchObject({ reference: { name: "Price sheet", text } });
    st.agent = { id: A1, instruction: "List every risk the customer raised.", reference_name: null, reference_text: null };
    await post({ run: A1, sessionIds: [S1] });
    expect(st.asked.at(-1)).not.toHaveProperty("reference");
  });
  it("a company at the live-agent ceiling is told to retire one, and nothing is saved (review 2026-12-20)", async () => {
    st.live = 200;
    const r = await post({ name: "Risks", instruction: "List every risk the customer raised, with the line." });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toContain("Retire one");
    expect(st.inserted).toEqual([]);
    st.live = 199;
    expect((await post({ name: "Risks", instruction: "List every risk the customer raised, with the line." })).status).toBe(200);
  });
  it("lists every live agent past the old 50, read in pages", async () => {
    st.list = Array.from({ length: 60 }, (_, i) => ({ id: `a${i}`, name: `A${i}`, instruction: "x", created_at: "2026-12-01", reference_name: null, reference_text: null }));
    const j = await (await GET(new NextRequest("http://x/api/coach/remote/on-demand-agents"))).json();
    expect(j.agents).toHaveLength(60);
  });
});

describe("on-demand agent run claim (sweep 2026-12-25)", () => {
  const S2 = "00000000-0000-4000-8000-000000000002";
  const A2 = "00000000-0000-4000-8000-0000000000a2";
  it("allowed: a run holds a key of the asker, the agent and a hash of the calls, and gives it back when it ends", async () => {
    const r = await post({ run: A1, sessionIds: [S2, S1, S1] });
    expect(r.status).toBe(200);
    expect(st.asked).toHaveLength(1);
    const key = claims.calls[0]![1];
    expect(key).toMatch(new RegExp(`^agent:u1:${A1}:[0-9a-f]{64}$`));
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    // The same calls in another order, or repeated, are the same key; another agent or other calls are another.
    await post({ run: A1, sessionIds: [S1, S2] });
    expect(claims.calls[2]![1]).toBe(key);
    st.agent = { id: A2, instruction: "List every risk the customer raised, with the line." };
    await post({ run: A2, sessionIds: [S1, S2] });
    expect(claims.calls[4]![1]).not.toBe(key);
    await post({ run: A1, sessionIds: [S1] });
    expect(claims.calls[6]![1]).not.toBe(key);
  });
  it("released when the run fails, too", async () => {
    const { askCoach } = await import("@/lib/coach/remote/askCoach");
    vi.mocked(askCoach).mockRejectedValueOnce(new Error("model down"));
    await expect(post({ run: A1, sessionIds: [S1] })).rejects.toThrow("model down");
    expect(claims.calls.map((c) => c[0])).toEqual(["claim", "release"]);
  });
  it("refused: the same agent on the same calls pressed again while it runs is a 409 busy answer, and nothing is paid for", async () => {
    await post({ run: A1, sessionIds: [S1] });
    const key = claims.calls[0]![1];
    claims.held.add(key);
    claims.calls = [];
    st.asked = [];
    const r = await post({ run: A1, sessionIds: [S1] });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.asked).toEqual([]);
    // A run it did not win never gives the other run's claim back.
    expect(claims.calls).toEqual([["claim", key]]);
    // Another agent on the same calls is not held.
    st.agent = { id: A2, instruction: "List every risk the customer raised, with the line." };
    expect((await post({ run: A2, sessionIds: [S1] })).status).toBe(200);
    expect(st.asked).toHaveLength(1);
  });
  it("a key holds ids and a hash only, never the instruction or the document", async () => {
    st.agent = { id: A1, instruction: "Check each price quoted against the sheet.", reference_name: "Price sheet", reference_text: "Seats are sold in packs of ten." };
    await post({ run: A1, sessionIds: [S1] });
    const key = claims.calls[0]![1];
    expect(key).not.toMatch(/price|sheet|packs/i);
    expect(key).not.toContain(S1);
  });
  it("create and retire take no run claim", async () => {
    await post({ name: "Risks", instruction: "List every risk the customer raised." });
    await post({ retire: A1 });
    expect(claims.calls).toEqual([]);
  });
});
