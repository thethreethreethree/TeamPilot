import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Review round 55: a run that took its once-only claim (agent_fires) and never saved its agent_runs row is listed to the
 * people who may see the agent's runs. Pinned:
 *   · a claim with no run, older than the cut-off, is listed; one with a run, or younger, is not;
 *   · every claim shape that never gets a run under its own key is left out: approve:<run>, the call-outcome day key
 *     outcome:d:…, and a call-outcome source key (outcome:s:… / outcome:a:…) whose run lost the day key; the source key
 *     is listed only when it took the day key itself and no run of that span was saved;
 *   · the real call-outcome and approval paths leave nothing listed when they finish as designed;
 *   · the reads are pinned to the company and the agents asked about, bounded, and a failed read answers "failed";
 *   · no route runs longer than the cut-off allows, and every claim site is one this file accounts for.
 */
const st = vi.hoisted(() => ({
  agents: [] as unknown[],
  claimed: new Map<string, string>(),
  runs: [] as Array<Record<string, unknown>>,
  clock: 0,
  run: null as Record<string, unknown> | null,
  agentRow: null as Record<string, unknown> | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../webhooks", () => ({ webhooksConfigured: () => true }));
vi.mock("../../revenue/dealCalls", () => ({ loadDealCalls: vi.fn() }));
vi.mock("../../revenue/dealBriefRun", () => ({ writeDealBrief: vi.fn() }));
vi.mock("../../hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set()) }));
vi.mock("../../askCoach", () => ({ askCoach: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
import { approveRun, callLinkedFireKey, changeFireKey, collateralOpenFireKey, commentTagFireKey, contactAddedFireKey, dealCreatedFireKey, outcomeDayKey, outcomeFireKey, runAgentsForCallOutcome } from "../agents";
import { atRiskDayKey, atRiskFireKey, closeFireKey, nextCallFireKey, quietFireKey } from "../../revenue/daily";
import { CLAIMS_WINDOW, CUT_OFF_AFTER_MS, OUTCOME_PAIR_MS, readUnfinishedRuns, unfinishedRuns, type Claim, type Unfinished } from "../unfinishedRuns";

const T0 = Date.parse("2026-12-20T10:00:00.000Z");
const NOW = T0 + 60 * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const c = (fire_key: string, ms = T0, agent_id = "a1"): Claim => ({ agent_id, fire_key, created_at: iso(ms) });
const none = new Set<string>();
const done = (...cl: Claim[]) => new Set(cl.map((x) => `${x.agent_id}|${x.fire_key}`));

describe("unfinishedRuns: which claims are listed", () => {
  it("a claim with no run, older than the cut-off, is listed with its agent and time", () => {
    const k = changeFireKey("d1", "stage", "s0", "open:Proposal");
    expect(unfinishedRuns([c(k)], none, NOW)).toEqual([{ agent_id: "a1", created_at: iso(T0) }]);
  });
  it("a claim whose run was saved is not listed", () => {
    const k = changeFireKey("d1", "stage", "s0", "open:Proposal");
    expect(unfinishedRuns([c(k)], done(c(k)), NOW)).toEqual([]);
  });
  it("a run saved by another agent under the same key doesn't count for this one", () => {
    const k = dealCreatedFireKey("d1");
    expect(unfinishedRuns([c(k)], done(c(k, T0, "a2")), NOW)).toHaveLength(1);
  });
  it("a claim younger than the cut-off may still be running, so it is not listed; one just past it is", () => {
    const k = dealCreatedFireKey("d1");
    expect(unfinishedRuns([c(k, NOW - CUT_OFF_AFTER_MS)], none, NOW)).toEqual([]);
    expect(unfinishedRuns([c(k, NOW - CUT_OFF_AFTER_MS - 1)], none, NOW)).toHaveLength(1);
  });
  it.each([
    ["change:", changeFireKey("d1", "amount", 5, "10")],
    ["call:", callLinkedFireKey("d1", "s1")],
    ["created:", dealCreatedFireKey("d1")],
    ["open:", collateralOpenFireKey("l1")],
    ["tag:", commentTagFireKey("c1", "pricing")],
    ["contact:", contactAddedFireKey("d1", "p1")],
    ["close:", closeFireKey("d1", "2026-12-30", 7)],
    ["quiet:", quietFireKey("d1", null)],
    ["nextcall:", nextCallFireKey("d1", "2026-12-21")],
  ])("a %s claim is saved on its run, so with no run it is listed", (_s, key) => {
    expect(unfinishedRuns([c(key)], none, NOW)).toHaveLength(1);
  });
  it("excluded: approve:<run> (its run is saved under approves_run)", () => {
    expect(unfinishedRuns([c("approve:7")], none, NOW)).toEqual([]);
  });
  it("excluded: the call-outcome day key outcome:d:… (its run is saved under the first key)", () => {
    expect(unfinishedRuns([c(outcomeDayKey("d1", "sold", "2026-12-20"))], none, NOW)).toEqual([]);
  });
  it.each([
    ["outcome:s:", outcomeFireKey({ sessionId: "s1", outcome: "sold" })],
    ["outcome:a:", outcomeFireKey({ activityId: "77" })],
  ])("excluded: an %s key whose run lost the day key to an earlier run", (_s, key) => {
    const day = c(outcomeDayKey("d1", "sold", "2026-12-20"), T0 - 5 * 60_000);
    const first = c(outcomeFireKey({ activityId: "1" }), T0 - 5 * 60_000 - 50);
    expect(unfinishedRuns([first, day, c(key)], done(first), NOW)).toEqual([]);
  });
  it.each([
    ["outcome:s:", outcomeFireKey({ sessionId: "s1", outcome: "sold" })],
    ["outcome:a:", outcomeFireKey({ activityId: "77" })],
  ])("excluded: an %s key with no day key after it (the day claim failed or was never reached)", (_s, key) => {
    expect(unfinishedRuns([c(key)], none, NOW)).toEqual([]);
  });
  it.each([
    ["outcome:s:", outcomeFireKey({ sessionId: "s1", outcome: "sold" })],
    ["outcome:a:", outcomeFireKey({ activityId: "77" })],
  ])("listed: an %s key that took the day key right after it and saved no run", (_s, key) => {
    const day = c(outcomeDayKey("d1", "sold", "2026-12-20"), T0 + 40);
    expect(unfinishedRuns([c(key), day], none, NOW)).toEqual([{ agent_id: "a1", created_at: iso(T0) }]);
  });
  it("a day key further than the pair span after the source key doesn't make it listed", () => {
    const key = outcomeFireKey({ activityId: "77" });
    expect(unfinishedRuns([c(key), c(outcomeDayKey("d1", "sold", "x"), T0 + OUTCOME_PAIR_MS + 1)], none, NOW)).toEqual([]);
    expect(unfinishedRuns([c(key), c(outcomeDayKey("d1", "sold", "x"), T0 + OUTCOME_PAIR_MS)], none, NOW)).toHaveLength(1);
  });
  it("another agent's day key doesn't pair with this agent's source key", () => {
    expect(unfinishedRuns([c(outcomeFireKey({ activityId: "77" })), c(outcomeDayKey("d1", "sold", "x"), T0 + 40, "a2")], none, NOW)).toEqual([]);
  });
  it("two sources racing for one day key: the one whose run was saved took it, so the other isn't listed", () => {
    const a = c(outcomeFireKey({ activityId: "1" }), T0);
    const b = c(outcomeFireKey({ sessionId: "s1", outcome: "sold" }), T0 + 10);
    const day = c(outcomeDayKey("d1", "sold", "x"), T0 + 20);
    expect(unfinishedRuns([a, b, day], done(a), NOW)).toEqual([]);
    // Neither saved: only the latest before the day key is the one that took it.
    expect(unfinishedRuns([a, b, day], none, NOW)).toEqual([{ agent_id: "a1", created_at: iso(T0 + 10) }]);
  });
  it("a source key taken after the day key didn't take it: the one before it did", () => {
    const took = c(outcomeFireKey({ activityId: "1" }), T0 - 20_000 - 5);
    const day = c(outcomeDayKey("d1", "sold", "x"), T0 - 20_000);
    const lost = c(outcomeFireKey({ sessionId: "s1", outcome: "sold" }), T0);
    expect(unfinishedRuns([took, day, lost], none, NOW)).toEqual([{ agent_id: "a1", created_at: took.created_at }]);
  });
  it("claims at or before the window's edge wait for a later look; newest first", () => {
    const old = c(dealCreatedFireKey("d1"), T0 - 1000);
    const newer = c(dealCreatedFireKey("d2"), T0);
    expect(unfinishedRuns([old, newer], none, NOW, T0 - 1000)).toEqual([{ agent_id: "a1", created_at: iso(T0) }]);
    expect(unfinishedRuns([old, newer], none, NOW).map((u) => u.created_at)).toEqual([iso(T0), iso(T0 - 1000)]);
  });
});

// The real run paths, recording what they write: claims with a database time each, and runs.
const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "limit", "contains", "order", "range"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: table === "remote_prospects_current" ? { id: "d1", name: "Acme", rep_id: "rep-1", status: "open", stage_label: null, amount: 10 } : table === "agent_runs" ? st.run : table === "agents" ? st.agentRow : table === "profiles" ? { full_name: "Dana Rep", status: "active" } : null, error: null });
    q.then = (r: (v: unknown) => unknown) => r({ data: table === "agents" ? st.agents : [], error: null });
    q.insert = (arg: Record<string, unknown> | Array<Record<string, unknown>>) => {
      const row = Array.isArray(arg) ? arg[0]! : arg;
      let e: { code?: string; message: string } | null = null;
      if (table === "agent_fires") {
        // One insert is all or nothing and stamps every row with one database time, as Postgres (supervisor round 80).
        const ks = (Array.isArray(arg) ? arg : [arg]).map((x) => `${x.agent_id}|${x.fire_key}`);
        if (ks.some((k) => st.claimed.has(k))) e = { code: "23505", message: "dupe" };
        else {
          const at = iso(T0 + (st.clock += 7));
          for (const k of ks) st.claimed.set(k, at);
        }
      }
      if (table === "agent_runs") st.runs.push(row);
      return Object.assign(Promise.resolve({ error: e }), { select: () => ({ single: async () => ({ data: { id: "x" }, error: null }) }) });
    };
    return q;
  },
  rpc: async () => ({ data: true, error: null }),
} as never;
const claimsWritten = (): Claim[] => [...st.claimed].map(([k, at]) => ({ agent_id: k.split("|")[0]!, fire_key: k.slice(k.indexOf("|") + 1), created_at: at }));
const runKeys = () => new Set(st.runs.filter((r) => r.fire_key).map((r) => `${r.agent_id}|${r.fire_key}`));
beforeEach(() => {
  st.agents = [];
  st.claimed = new Map();
  st.runs = [];
  st.clock = 0;
  st.run = null;
  st.agentRow = null;
});

describe("the real paths, finished as designed, leave nothing listed", () => {
  const agent = { id: "a1", company_id: "co1", owner_id: "mgr", name: "a1", trigger: { kind: "call_outcome", outcomes: ["sold"] }, actions: [{ kind: "webhook" }] };
  it("one call logged twice (a dial, then its recording): the second run lost the day key and stored nothing", async () => {
    st.agents = [agent];
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "sold", fireKey: outcomeFireKey({ activityId: "77" }), at: T0 });
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "sold", sessionId: "s1", fireKey: outcomeFireKey({ sessionId: "s1", outcome: "sold" }), at: T0 });
    // The second insert is refused whole (supervisor round 80); its own key is then kept alone (round 81), after the day
    // claim it lost to, so it is paired with nothing and never listed.
    expect(claimsWritten().map((x) => x.fire_key.split(":").slice(0, 2).join(":"))).toEqual(["outcome:a", "outcome:d", "outcome:s"]);
    expect(st.runs).toHaveLength(1);
    expect(unfinishedRuns(claimsWritten(), runKeys(), NOW)).toEqual([]);
  });
  it("the same run cut off before saving its run is listed once, at its first claim", async () => {
    st.agents = [agent];
    await runAgentsForCallOutcome(admin, { companyId: "co1", prospectId: "d1", outcome: "sold", fireKey: outcomeFireKey({ activityId: "77" }), at: T0 });
    const first = claimsWritten()[0]!;
    expect(unfinishedRuns(claimsWritten(), none, NOW)).toEqual([{ agent_id: "a1", created_at: first.created_at }]);
  });
  it("an approval carried out: its approve:<run> claim has a run under approves_run, never under the key", async () => {
    st.run = { id: 7, agent_id: "a1", prospect_id: "d1", session_id: null, tracker_id: null, skipped: "Waiting for approval", test: false };
    st.agentRow = { ...agent, trigger: { kind: "deal_created" }, needs_approval: true, enabled: true };
    await approveRun(admin, "co1", 7);
    expect(claimsWritten().map((x) => x.fire_key)).toEqual(["approve:7"]);
    expect(st.runs[0]).toMatchObject({ approves_run: 7 });
    expect(unfinishedRuns(claimsWritten(), runKeys(), NOW)).toEqual([]);
  });
});

// readUnfinishedRuns against a recorded fake: what was asked, of which table, with which filters.
type Asked = { table: string; eq: Record<string, string>; lt?: [string, string]; in?: string[]; limit?: number };
const rd = vi.hoisted(() => ({ fires: [] as Claim[], runs: [] as Array<{ agent_id: string; fire_key: string; company_id: string }>, asked: [] as Asked[], failOn: null as string | null, fireCompany: new Map<string, string>() }));
const reader = {
  from: (table: string) => {
    const a: Asked = { table, eq: {} };
    rd.asked.push(a);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order"]) q[m] = () => q;
    q.eq = (col: string, v: string) => ((a.eq[col] = v), q);
    q.lt = (col: string, v: string) => ((a.lt = [col, v]), q);
    q.in = (_col: string, v: string[]) => ((a.in = v), q);
    const rows = () => {
      if (rd.failOn === table) return { data: null, error: { message: "boom" } };
      if (table === "agent_fires") {
        const out = rd.fires.filter((f) => f.agent_id === a.eq.agent_id && (rd.fireCompany.get(f.fire_key) ?? "co1") === a.eq.company_id && (!a.lt || f.created_at < a.lt[1])).sort((x, y) => y.created_at.localeCompare(x.created_at));
        return { data: out.slice(0, a.limit ?? out.length), error: null };
      }
      return { data: rd.runs.filter((r) => r.agent_id === a.eq.agent_id && r.company_id === a.eq.company_id && (a.in ?? []).includes(r.fire_key)).map((r) => ({ fire_key: r.fire_key })), error: null };
    };
    q.limit = async (n: number) => ((a.limit = n), rows());
    q.range = async (f: number, t: number) => {
      const r = rows();
      return r.error ? r : { data: (r.data ?? []).slice(f, t + 1), error: null };
    };
    return q;
  },
} as never;

describe("readUnfinishedRuns", () => {
  beforeEach(() => {
    rd.fires = [];
    rd.runs = [];
    rd.asked = [];
    rd.failOn = null;
    rd.fireCompany = new Map();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  it("lists a claim with no run and leaves out one with a run, by-design keys never asked about", async () => {
    rd.fires = [c("created:d1"), c("created:d2"), c("approve:9"), c(outcomeDayKey("d1", "sold", "x"))];
    rd.runs = [{ agent_id: "a1", fire_key: "created:d2", company_id: "co1" }];
    expect(await readUnfinishedRuns(reader, "co1", ["a1"], NOW)).toEqual([{ agent_id: "a1", created_at: iso(T0) }]);
    const runsAsked = rd.asked.filter((x) => x.table === "agent_runs");
    expect(runsAsked.flatMap((x) => x.in ?? []).sort()).toEqual(["created:d1", "created:d2"]);
  });
  it("is pinned to the company and to each agent asked about, on both tables, and bounded", async () => {
    rd.fires = [c("created:d1"), c("created:d2", T0, "a2"), c("created:d3", T0, "other")];
    const out = (await readUnfinishedRuns(reader, "co1", ["a1", "a2"], NOW)) as Unfinished[];
    expect(out).toHaveLength(2);
    expect(out.map((u) => u.agent_id).sort()).toEqual(["a1", "a2"]);
    for (const x of rd.asked) expect(x.eq.company_id).toBe("co1");
    expect(rd.asked.filter((x) => x.table === "agent_fires").map((x) => x.eq.agent_id).sort()).toEqual(["a1", "a2"]);
    for (const x of rd.asked.filter((y) => y.table === "agent_fires")) {
      expect(x.limit).toBe(CLAIMS_WINDOW);
      expect(x.lt).toEqual(["created_at", iso(NOW - CUT_OFF_AFTER_MS + OUTCOME_PAIR_MS)]);
    }
    for (const x of rd.asked.filter((y) => y.table === "agent_runs")) expect(x.eq.agent_id).toBeDefined();
  });
  it("another company's claim on the same agent id is never read", async () => {
    rd.fires = [c("created:d1")];
    rd.fireCompany.set("created:d1", "co2");
    expect(await readUnfinishedRuns(reader, "co1", ["a1"], NOW)).toEqual([]);
  });
  it("a run saved in another company doesn't count as this claim's run", async () => {
    rd.fires = [c("created:d1")];
    rd.runs = [{ agent_id: "a1", fire_key: "created:d1", company_id: "co2" }];
    expect(await readUnfinishedRuns(reader, "co1", ["a1"], NOW)).toHaveLength(1);
  });
  it("asks the run table in groups small enough for the URL", async () => {
    rd.fires = Array.from({ length: 65 }, (_, i) => c(`created:d${i}`, T0 - i));
    await readUnfinishedRuns(reader, "co1", ["a1"], NOW);
    const sizes = rd.asked.filter((x) => x.table === "agent_runs").map((x) => x.in?.length);
    expect(sizes).toEqual([30, 30, 5]);
  });
  it("a full window leaves out claims near its oldest end, where a partner may be past it", async () => {
    rd.fires = Array.from({ length: CLAIMS_WINDOW + 5 }, (_, i) => c(`created:d${i}`, T0 - i * 1000));
    const out = (await readUnfinishedRuns(reader, "co1", ["a1"], NOW)) as Unfinished[];
    const oldestRead = T0 - (CLAIMS_WINDOW - 1) * 1000;
    expect(out.length).toBe(CLAIMS_WINDOW - 61);
    expect(Math.min(...out.map((u) => Date.parse(u.created_at)))).toBeGreaterThan(oldestRead + OUTCOME_PAIR_MS);
  });
  it("several agents come back newest first, whichever agent was read first", async () => {
    rd.fires = [c("created:d1", T0 - 5000, "a1"), c("created:d2", T0, "a2"), c("created:d3", T0 - 9000, "a2")];
    expect(((await readUnfinishedRuns(reader, "co1", ["a1", "a2"], NOW)) as Unfinished[]).map((u) => [u.agent_id, u.created_at])).toEqual([["a2", iso(T0)], ["a1", iso(T0 - 5000)], ["a2", iso(T0 - 9000)]]);
  });
  it("no agents asks nothing", async () => {
    expect(await readUnfinishedRuns(reader, "co1", [], NOW)).toEqual([]);
    expect(rd.asked).toEqual([]);
  });
  it.each(["agent_fires", "agent_runs"])("a failed %s read answers failed, never an empty list", async (table) => {
    rd.fires = [c("created:d1")];
    rd.failOn = table;
    expect(await readUnfinishedRuns(reader, "co1", ["a1"], NOW)).toBe("failed");
  });
  it("a client that throws answers failed", async () => {
    const broken = { from: () => { throw new Error("no client"); } } as never;
    expect(await readUnfinishedRuns(broken, "co1", ["a1"], NOW)).toBe("failed");
  });
});

describe("drift guards", () => {
  const root = path.resolve(__dirname, "../../../../../..");
  const routes = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    if (n === "__tests__" || n === "node_modules") return [];
    return statSync(p).isDirectory() ? routes(p) : n === "route.ts" ? [p] : [];
  });
  it("no route runs longer than half the cut-off, so a claim that old is never still running", () => {
    const all = routes(path.join(root, "src/app"));
    expect(all.length).toBeGreaterThan(100);
    const longest = Math.max(...all.map((f) => Number(readFileSync(f, "utf8").match(/export const maxDuration = (\d+)/)?.[1] ?? 0)));
    expect(longest).toBe(300);
    expect(longest * 1000 * 2).toBeLessThanOrEqual(CUT_OFF_AFTER_MS);
    // A route without its own maxDuration takes the platform's default; vercel.json sets none.
    expect(readFileSync(path.join(root, "vercel.json"), "utf8")).not.toMatch(/maxDuration/);
  });
  it("every claim site is one this file accounts for (a new one needs its key shape checked here)", () => {
    const count = (f: string) => (readFileSync(path.join(root, f), "utf8").match(/from\("agent_fires"\)\.insert/g) ?? []).length;
    expect(count("src/lib/coach/remote/engage/agents.ts")).toBe(9); // round 81: a call-outcome source key kept alone
    expect(count("src/lib/coach/remote/revenue/daily.ts")).toBe(2);
  });
  it("an at-risk run's day key is never listed as a run that saved nothing (supervisor round 79, cross-exam round 80)", () => {
    const D = "11111111-1111-4111-8111-111111111111";
    const turn = atRiskFireKey(D, "2027-01-01");
    const today = atRiskDayKey(D, "2027-01-02");
    // One insert: the same instant. The run is saved under the turn's key.
    expect(unfinishedRuns([c(today), c(turn)], new Set([`a1|${turn}`]), NOW)).toEqual([]);
    // Cut off before its run was saved: listed once, not twice.
    expect(unfinishedRuns([c(today), c(turn)], none, NOW)).toEqual([{ agent_id: "a1", created_at: iso(T0), deal_id: D }]);
    // A day key alone is never listed; each agent's cut-off turn stands on its own.
    expect(unfinishedRuns([c(today, T0 + 1000), c(turn, T0), c(turn, T0, "a2")], none, NOW)).toHaveLength(2);
    expect(unfinishedRuns([c(today, T0 + 1000)], none, NOW)).toEqual([]);
  });
  it("usage counts and the measure route read runs only, never claims", () => {
    for (const f of ["src/lib/coach/remote/engage/agentUsageRead.ts", "src/app/api/coach/remote/agents/[id]/measure/route.ts", "src/lib/coach/remote/engage/agentMeasure.ts"]) {
      const src = readFileSync(path.join(root, f), "utf8");
      expect(src).not.toMatch(/agent_fires|unfinishedRuns/);
    }
  });
});
