import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/prospects — the Remote Sales pipeline (2026-11-23). Pinned: a prospect is created in ONE call to
 * rss_create_prospect (all or nothing); a call already in a pipeline is a 409; someone else's call is a 403 that says
 * why; a failed pipeline read is a 500, never an empty pipeline; ?repId is a uuid or "team".
 */
const st = vi.hoisted(() => ({
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcResult: { data: "p-new", error: null } as { data: unknown; error: { code?: string; message: string } | null },
  list: [] as unknown[] | null,
  listArg: "unset" as unknown,
  adminRpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  insertError: null as { message: string } | null,
  view: {} as Record<string, boolean>,
  viewErr: null as { message: string } | null,
}));

vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
// 0486 (C-AI-59): the new-deal agents run after the reply — run inline here and recorded.
const fired = vi.hoisted(() => ({ created: [] as unknown[], linked: [] as unknown[], outcome: [] as unknown[] }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void fn() }));
vi.mock("@/lib/coach/remote/engage/agents", () => ({
  runAgentsForDealCreated: vi.fn(async (_a: unknown, e: unknown) => void fired.created.push(e)),
  runAgentsForCallLinked: vi.fn(async (_a: unknown, e: unknown) => void fired.linked.push(e)),
  fireCallOutcomeOnLink: vi.fn(async (_a: unknown, e: unknown) => void fired.outcome.push(e)),
}));
const co = vi.hoisted(() => ({ ids: [] as string[], rows: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep-1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      st.rpc.push({ fn, args });
      if (fn === "rss_can_view_rep") return st.viewErr ? { data: null, error: st.viewErr } : { data: st.view[String(args.rep)] === true, error: null };
      return st.rpcResult;
    },
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => (st.inserts.push({ table, row }), { error: st.insertError }),
      // the split read (0394): none; the company's timezone (review 2026-12-14): Pacific
      select: () => ({
        in: () => ({ limit: async () => ({ data: [], error: null }) }),
        eq: () => ({ maybeSingle: async () => ({ data: table === "companies" ? { timezone: "America/Los_Angeles" } : null, error: null }) }),
      }),
    }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => (st.adminRpc.push({ fn, args }), { data: fn === "rss_co_owned_deals" ? co.ids : "acc-1", error: null }),
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in"]) q[m] = () => q;
      q.limit = async () => ({ data: [], error: null });
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/remote/prospects", () => ({
  listProspects: vi.fn(async (_db: unknown, repId: unknown, opts?: { ids?: string[] }) => (opts?.ids ? co.rows : ((st.listArg = repId), st.list))),
}));
vi.mock("@/lib/coach/remote/macroMode", () => ({ pipelineTotals: () => ({ whole: true }) }));

import { NextRequest } from "next/server";
import { GET, POST } from "../route";

const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
const get = (q = "") => GET(new NextRequest(`http://x/api${q}`));
const CALL = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  st.rpc = [];
  st.rpcResult = { data: "p-new", error: null };
  st.list = [];
  st.listArg = "unset";
  st.adminRpc = [];
  st.inserts = [];
  st.insertError = null;
  st.view = {};
  st.viewErr = null;
});

describe("adding a prospect", () => {
  it("is one transaction carrying every first fact and the call", async () => {
    const res = await post({ name: "Pat", organization: "Acme", amount: 120, stageLabel: "Demo", nextCallDate: "2026-11-30", sessionId: CALL });
    expect(await res.json()).toEqual({ id: "p-new", linked: true });
    expect(st.rpc).toEqual([{ fn: "rss_create_prospect", args: { p_name: "Pat", p_organization: "Acme", p_amount: 120, p_stage_label: "Demo", p_next_call: "2026-11-30", p_session: CALL, p_source: null } }]);
  });

  it("a deal made from a call runs that call's call-added agents too; without a call, none (review 2026-12-20)", async () => {
    fired.linked = [];
    await post({ name: "Pat", sessionId: CALL });
    expect(fired.linked).toEqual([{ companyId: "co1", prospectId: "p-new", sessionId: CALL }]);
    fired.linked = [];
    await post({ name: "Pat" });
    expect(fired.linked).toEqual([]);
  });
  it("C-ENG-04 (Gong builder 4): a deal made from a call runs the outcome agents for the outcome it already has; without a call, none", async () => {
    fired.outcome = [];
    await post({ name: "Pat", sessionId: CALL });
    expect(fired.outcome).toEqual([{ companyId: "co1", sessionId: CALL }]);
    fired.outcome = [];
    await post({ name: "Pat" });
    expect(fired.outcome).toEqual([]);
  });

  it("a company named on the deal becomes its account (0370): found or made by the company key, then an 'account' event", async () => {
    await post({ name: "Pat", organization: " Acme " });
    expect(st.adminRpc).toEqual([{ fn: "rss_account_find_or_create", args: { p_company: "co1", p_actor: "rep-1", p_name: "Acme" } }]);
    expect(st.inserts).toEqual([{ table: "remote_prospect_events", row: { prospect_id: "p-new", company_id: "co1", kind: "account", value: { account_id: "acc-1" }, actor_id: "rep-1" } }]);
  });

  it("no company, no account step", async () => {
    await post({ name: "Pat" });
    expect(st.adminRpc).toEqual([]);
    expect(st.inserts).toEqual([]);
  });

  it("an account that can't be set is said, with the new deal's id — not a silent success", async () => {
    st.insertError = { message: "boom" };
    const res = await post({ name: "Pat", organization: "Acme" });
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ id: "p-new", error: expect.stringContaining("account") });
  });

  it("carries the lead source in the same transaction (0313)", async () => {
    await post({ name: "Pat", source: " Webinar " });
    expect(st.rpc[0]).toMatchObject({ fn: "rss_create_prospect", args: { p_name: "Pat", p_source: "Webinar" } });
  });

  it("a call already in a pipeline → 409", async () => {
    st.rpcResult = { data: null, error: { code: "23505", message: "dup" } };
    expect((await post({ name: "Pat", sessionId: CALL })).status).toBe(409);
  });

  it("someone else's call → 403 that says only the call's rep can add it", async () => {
    st.rpcResult = { data: null, error: { code: "42501", message: "denied" } };
    const res = await post({ name: "Pat", sessionId: CALL });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/only the rep who took this call/i);
  });

  it("any other failure → 500, never a fake id", async () => {
    st.rpcResult = { data: null, error: { message: "boom" } };
    expect((await post({ name: "Pat" })).status).toBe(500);
  });

  it("a name is required", async () => {
    expect((await post({ name: "  " })).status).toBe(400);
    expect(st.rpc).toEqual([]);
  });
});

describe("reading the pipeline", () => {
  it("defaults to the caller's own; 'team' reads everything RLS allows", async () => {
    await get();
    expect(st.listArg).toBe("rep-1");
    await get("?repId=team");
    expect(st.listArg).toBeUndefined();
  });

  it("a repId that isn't a uuid is refused before any read", async () => {
    expect((await get("?repId=drop")).status).toBe(400);
    expect(st.listArg).toBe("unset");
  });

  it("a failed read is a 500, never an empty pipeline", async () => {
    st.list = null;
    expect((await get()).status).toBe(500);
  });
  it("your own pipeline carries your co-owned deals, without signals or sentiment read past a hide (0395 review)", async () => {
    co.ids = ["c9"];
    co.rows = [{ id: "c9", repId: "other", signals: { pricingMentioned: true }, sentiment: { trend: "down" } }];
    const j = await (await get()).json();
    expect(j.coOwned).toEqual([expect.objectContaining({ id: "c9", sentiment: null })]);
    expect(j.coOwned[0].signals).toBeUndefined();
    co.ids = [];
    co.rows = [];
  });
  it("a manager's one-rep view carries that rep's co-owned deals and their share totals (pipeline review 2026-12-20)", async () => {
    const R2 = "22222222-2222-4222-8222-222222222222";
    st.view = { [R2]: true, peer: true };
    st.list = [{ id: "d1", repId: R2, status: "won", amount: 400, closedAt: null }];
    co.ids = ["c1", "c2"];
    co.rows = [
      { id: "c1", repId: "peer", name: "Seen Co", organization: "Seen", stageLabel: "Demo", status: "open", amount: 100, signals: { pricingMentioned: true }, sentiment: { trend: "up" } },
      { id: "c2", repId: "outside", name: "Hidden Co", organization: "Hidden", stageLabel: "Proposal", status: "open", amount: 50 },
    ];
    const j = await (await get(`?repId=${R2}`)).json();
    expect(st.adminRpc).toContainEqual({ fn: "rss_co_owned_deals", args: { p_user: R2 } });
    expect(j.coOwned.map((c: { id: string }) => c.id)).toEqual(["c1", "c2"]);
    expect(j.coOwned[0]).toMatchObject({ name: "Seen Co", sentiment: null });
    expect(j.coOwned[0].signals).toBeUndefined();
    // A deal whose rep the manager can't view keeps its numbers, not its name.
    expect(j.coOwned[1]).toMatchObject({ name: null, organization: null, stageLabel: null, amount: 50 });
    expect(j.totals).toEqual({ open: { count: 0, amount: 0 }, won: { count: 1, amount: 400 }, lost: { count: 0, amount: 0 } });
    co.ids = [];
    co.rows = [];
    st.list = [];
  });
  it("a rep the caller may not view gets no co-owned deals; a failed check is a 500", async () => {
    const R3 = "33333333-3333-4333-8333-333333333333";
    co.ids = ["c1"];
    co.rows = [{ id: "c1", repId: "peer", name: "X", status: "open", amount: 1 }];
    const j = await (await get(`?repId=${R3}`)).json();
    expect(j.coOwned).toEqual([]);
    expect(j.totals).toEqual({ whole: true });
    expect(st.adminRpc.some((x) => x.fn === "rss_co_owned_deals")).toBe(false);
    st.viewErr = { message: "boom" };
    expect((await get(`?repId=${R3}`)).status).toBe(500);
    co.ids = [];
    co.rows = [];
  });
  it("says the company's today, in its timezone, for the quarter and close dates (review 2026-12-20)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-01T02:00:00Z"));
    try {
      st.list = [];
      const j = await (await get()).json();
      expect(j.today).toBe("2026-12-31");
    } finally {
      vi.useRealTimers();
    }
  });
  it("each closed deal carries the day it closed in the company's timezone (review 2026-12-14)", async () => {
    st.list = [{ id: "d1", repId: "rep-1", status: "won", amount: 700, closedAt: "2027-04-01T01:00:00Z" }, { id: "d2", repId: "rep-1", status: "open", amount: 1, closedAt: null }];
    const j = await (await get()).json();
    expect(j.prospects.map((p: { closedOn: string | null }) => p.closedOn)).toEqual(["2027-03-31", null]);
    st.list = [];
  });
  it("each deal carries the day it was opened in the company's timezone (review 2026-12-20)", async () => {
    st.list = [{ id: "d1", repId: "rep-1", status: "open", amount: 700, createdAt: "2027-04-01T01:00:00Z", closedAt: null }];
    const j = await (await get()).json();
    expect(j.prospects[0].createdOn).toBe("2027-03-31");
    st.list = [];
  });
  it("your own pipeline's totals are your share; a team view's are whole (10b)", async () => {
    st.list = [{ id: "d1", repId: "rep-1", status: "open", amount: 1000 }];
    co.ids = ["c9"];
    co.rows = [{ id: "c9", repId: "other", status: "won", amount: 500 }];
    const mine = await (await get()).json();
    expect(mine.totals.open).toEqual({ count: 1, amount: 1000 });
    // c9 has no split read in this test (the admin split read answers none), so it isn't yours to count
    expect(mine.totals.won).toEqual({ count: 0, amount: 0 });
    co.ids = [];
    co.rows = [];
    const team = await (await get("?repId=team")).json();
    expect(team.totals).toEqual({ whole: true });
    expect(team.totalsByShare).toBe(false);
    st.list = [];
  });
  it("0486 (C-AI-59): a new deal runs the new-deal agents with its id; a refused create runs none", async () => {
    fired.created = [];
    st.rpcResult = { data: "p-new", error: null };
    const { POST } = await import("../route");
    const { NextRequest } = await import("next/server");
    await POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ name: "Acme" }) }));
    expect(fired.created).toEqual([{ companyId: "co1", prospectId: "p-new" }]);
    st.rpcResult = { data: null, error: { code: "42501", message: "no" } };
    await POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ name: "Acme" }) }));
    expect(fired.created).toHaveLength(1);
  });
});

