import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The buyer opening collateral runs its agents (0606; Gong gap C-ENG-04, follow-up on engagement). Pinned: only
 * "the buyer opens collateral" agents run, on the link's deal and in the link's company; once per agent and link; a
 * token that is not one, a link that is not found and any failed read never throw and run nothing. Whether THIS press
 * counted an open is the open route's check (0607, its test); here, a run that stops before its claim is logged and never
 * added to the run history, since anyone holding the link can press it (cross-exam round 53).
 */
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  claims: new Set<string>(),
  runs: [] as unknown[],
  keys: [] as string[],
  link: { id: "L1", company_id: "co1", prospect_id: "d1" } as Record<string, string> | null,
  fail: "" as "" | "link" | "agents",
  canSee: true,
  claimFails: false,
  agentCompany: [] as string[],
  tables: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("the test passes its own client"); } }));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
const admin = {
  from: (table: string) => {
    st.tables.push(table);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "is", "limit", "order", "in", "range"]) q[m] = () => q;
    q.eq = (col: string, v: string) => {
      if (table === "agents" && col === "company_id") st.agentCompany.push(v);
      return q;
    };
    q.maybeSingle = async () => {
      if (table === "collateral_links") return st.fail === "link" ? { data: null, error: { message: "down" } } : { data: st.link, error: null };
      return { data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 100 } : null, error: null };
    };
    q.then = (r: (v: unknown) => unknown) => {
      if (table === "agents") return r(st.fail === "agents" ? { data: null, error: { message: "down" } } : { data: st.agents, error: null });
      return r({ data: [], error: null });
    };
    q.insert = (row: Record<string, unknown>) => {
      const res = (() => {
        if (table === "agent_fires") {
          st.keys.push(String(row.fire_key));
          if (st.claimFails) return { error: { code: "57014", message: "timeout" } };
          const k = `${row.agent_id}|${row.fire_key}`;
          if (st.claims.has(k)) return { error: { code: "23505", message: "dup" } };
          st.claims.add(k);
          return { error: null };
        }
        if (table === "agent_runs") st.runs.push(row);
        return { error: null };
      })();
      const p = Promise.resolve(res) as Promise<unknown> & Record<string, unknown>;
      p.select = () => ({ maybeSingle: async () => ({ data: { id: "x" }, error: null }), single: async () => ({ data: { id: "x" }, error: null }) });
      return p;
    };
    return q;
  },
  rpc: async (fn: string) => ({ data: fn === "rss_agent_can_see" ? st.canSee : true, error: null }),
} as never;
import { collateralOpenFireKey, fireCollateralOpened } from "../agents";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz012-_9";
const agent = (id: string, kind: string) => ({ id, company_id: "co1", owner_id: "mgr", name: "Opened", trigger: { kind }, actions: [{ kind: "notify", to: "rep" }] });
beforeEach(() => {
  st.agents = [];
  st.claims = new Set();
  st.runs = [];
  st.keys = [];
  st.link = { id: "L1", company_id: "co1", prospect_id: "d1" };
  st.fail = "";
  st.canSee = true;
  st.claimFails = false;
  st.agentCompany = [];
  st.tables = [];
});

describe("fireCollateralOpened (C-ENG-04)", () => {
  it("runs only collateral-opened agents of the link's company, once per agent and link", async () => {
    st.agents = [agent("a1", "collateral_opened"), agent("a2", "deal_created")];
    await fireCollateralOpened(admin, TOKEN);
    expect(st.agentCompany).toEqual(["co1"]);
    expect(st.keys).toEqual([collateralOpenFireKey("L1")]);
    expect(st.runs.length).toBe(1);
    expect(st.runs[0]).toMatchObject({ agent_id: "a1" });
    await fireCollateralOpened(admin, TOKEN);
    expect(st.runs.length).toBe(1);
  });
  it("never asks whether the link was ever opened: the route calls it only for a press that counted (0607)", async () => {
    st.agents = [agent("a1", "collateral_opened")];
    await fireCollateralOpened(admin, TOKEN);
    expect(st.tables).not.toContain("collateral_link_opens");
  });
  it("a run that stops before its claim adds nothing to the run history, however often the link is pressed (cross-exam round 53)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    st.agents = [agent("a1", "collateral_opened")];
    st.canSee = false;
    for (let i = 0; i < 5; i++) await fireCollateralOpened(admin, TOKEN);
    expect(st.runs).toEqual([]);
    expect(st.keys).toEqual([]);
    expect(err.mock.calls.filter((c) => String(c[0]).includes("can't see this deal"))).toHaveLength(5);
    err.mockRestore();
  });
  it("a claim that fails (not already taken) acts on nothing and is logged as that, never as done by another run", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    st.agents = [agent("a1", "collateral_opened")];
    st.claimFails = true;
    await fireCollateralOpened(admin, TOKEN);
    expect(st.runs).toEqual([]);
    expect(err.mock.calls.some((c) => String(c[0]).includes("Couldn't claim this run"))).toBe(true);
    err.mockRestore();
  });
  it("a claimed run is still recorded with its fire key", async () => {
    st.agents = [agent("a1", "collateral_opened")];
    await fireCollateralOpened(admin, TOKEN);
    expect(st.runs[0]).toMatchObject({ agent_id: "a1", fire_key: collateralOpenFireKey("L1") });
  });
  it("a token that is not one reads nothing; a link not found runs nothing", async () => {
    st.agents = [agent("a1", "collateral_opened")];
    await fireCollateralOpened(admin, "short");
    expect(st.tables).toEqual([]);
    st.link = null;
    await fireCollateralOpened(admin, TOKEN);
    expect(st.runs).toEqual([]);
  });
  it.each(["link", "agents"] as const)("a failed %s read never throws and runs nothing", async (which) => {
    st.agents = [agent("a1", "collateral_opened")];
    st.fail = which;
    await expect(fireCollateralOpened(admin, TOKEN)).resolves.toBeUndefined();
    expect(st.runs).toEqual([]);
  });
});
