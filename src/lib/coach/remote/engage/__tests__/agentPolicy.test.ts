import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * C-PLAT-03 — the company agent policy's one verdict (CLAUDE.md §2.2), its input check, its stored-row reader
 * and the words a person reads. Each term both ways: a blocked kind is refused and an unblocked one runs; a waiting
 * kind makes the run wait and a non-waiting one doesn't; no policy changes nothing.
 */
vi.mock("server-only", () => ({}));
import { ActionZ } from "../agentSchema";
import {
  AGENT_ACTION_KINDS,
  agentPolicyVerdict,
  blockedDetail,
  parsePolicyInput,
  parsePolicyRow,
  policyCardLine,
  policySaveNotice,
  policySaveRefusal,
  readAgentPolicy,
  type AgentPolicy,
} from "../agentPolicy";

const P = (blocked: AgentPolicy["blocked"], approval: AgentPolicy["approval"] = []): AgentPolicy => ({ blocked, approval, setAt: "2026-12-25T10:00:00Z", setBy: "adm" });
const todo = { kind: "todo", title: "Call back" };
const brief = { kind: "brief" };
const hook = { kind: "webhook" };

describe("agentPolicyVerdict", () => {
  it("no policy: everything runs, nothing waits unless the agent asks", () => {
    expect(agentPolicyVerdict(null, { actions: [todo, brief] })).toEqual({ run: [todo, brief], blocked: [], waiting: [], none: false, companyWait: false, wait: false });
    expect(agentPolicyVerdict(null, { actions: [todo], needs_approval: true }).wait).toBe(true);
  });
  it("a blocked kind is refused; an unblocked kind still runs, in the agent's order", () => {
    const v = agentPolicyVerdict(P(["webhook"]), { actions: [todo, hook, brief] });
    expect(v.blocked).toEqual([hook]);
    expect(v.run).toEqual([todo, brief]);
    expect(v.none).toBe(false);
  });
  it("every kind blocked: none, and nothing waits (there is nothing to approve)", () => {
    const v = agentPolicyVerdict(P(["webhook", "todo"], []), { actions: [todo, hook], needs_approval: true });
    expect(v.none).toBe(true);
    expect(v.wait).toBe(false);
  });
  it("a waiting kind makes the run wait whatever the agent's own setting; a non-waiting kind does not", () => {
    const v = agentPolicyVerdict(P([], ["todo"]), { actions: [brief, todo], needs_approval: false });
    expect(v).toMatchObject({ companyWait: true, wait: true, waiting: [todo] });
    expect(agentPolicyVerdict(P([], ["todo"]), { actions: [brief], needs_approval: false })).toMatchObject({ companyWait: false, wait: false, waiting: [] });
  });
  it("a waiting kind that is also on a blocked action never makes the run wait for it", () => {
    const v = agentPolicyVerdict(parsePolicyRow({ blocked_actions: ["todo"], approval_actions: ["todo"] }), { actions: [todo, brief] });
    expect(v).toMatchObject({ blocked: [todo], run: [brief], companyWait: false, wait: false });
  });
});

describe("parsePolicyInput (PUT body)", () => {
  it("accepts known kinds, each once, in the fixed order", () => {
    expect(parsePolicyInput({ blocked: ["webhook", "brief", "brief"], approval: ["set_category"] })).toEqual({ blocked: ["brief", "webhook"], approval: ["set_category"] });
    expect(parsePolicyInput({ blocked: [], approval: [] })).toEqual({ blocked: [], approval: [] });
  });
  it.each([
    ["an unknown kind", { blocked: ["delete_deal"], approval: [] }],
    ["a kind both blocked and waiting", { blocked: ["todo"], approval: ["todo"] }],
    ["a missing list", { blocked: ["todo"] }],
    ["a non-array", { blocked: "todo", approval: [] }],
  ])("refuses %s", (_n, body) => {
    expect(parsePolicyInput(body as never)).toHaveProperty("error");
  });
});

describe("parsePolicyRow", () => {
  it("keeps known kinds only and carries who set it and when", () => {
    expect(parsePolicyRow({ blocked_actions: ["webhook", "teleport"], approval_actions: ["todo"], created_at: "2026-12-25T10:00:00Z", set_by: "adm" })).toEqual({ blocked: ["webhook"], approval: ["todo"], setAt: "2026-12-25T10:00:00Z", setBy: "adm" });
  });
});

describe("the words", () => {
  it("a refused step names what agents may not do", () => {
    expect(blockedDetail("webhook")).toBe("Not done: your company's agent policy doesn't let agents send webhooks to other systems.");
  });
  it("a refused save says why and what to do; a limited save says what is skipped and what waits", () => {
    expect(policySaveRefusal(agentPolicyVerdict(P(["todo", "webhook"]), { actions: [todo, hook] }))).toBe(
      "Your company's agent policy doesn't let agents add to-dos or send webhooks to other systems, so this agent could do nothing. Pick an action the policy allows, or ask a company admin to change the policy.",
    );
    expect(policySaveNotice(agentPolicyVerdict(P(["webhook"], ["todo"]), { actions: [todo, hook] }))).toBe(
      "Your company's agent policy doesn't let agents send webhooks to other systems, so that step is skipped each time it runs. Your company's agent policy makes agents that add to-dos wait for your approval before they act.",
    );
    expect(policySaveNotice(agentPolicyVerdict(null, { actions: [todo] }))).toBeNull();
  });
});

// Review round 44: an agent card's line, from the verdict alone, said of the agent (cards are read by people other than its owner).
describe("policyCardLine", () => {
  const notify = { kind: "notify", to: "rep" };
  it("names every skipped step, and the wait with what makes it wait", () => {
    expect(policyCardLine(agentPolicyVerdict(P(["webhook", "notify"], ["todo", "brief"]), { actions: [notify, hook, todo, brief] }))).toBe(
      "The company's agent policy skips its steps to send notifications and send webhooks to other systems. The company's agent policy makes it wait for its owner's approval before it acts, because it would add to-dos and write the deal brief.",
    );
    expect(policyCardLine(agentPolicyVerdict(P(["webhook"]), { actions: [brief, hook] }))).toBe("The company's agent policy skips its step to send webhooks to other systems.");
  });
  it("an agent left with nothing to do says so; one the policy does not touch says nothing", () => {
    expect(policyCardLine(agentPolicyVerdict(P(["webhook", "todo"]), { actions: [hook, todo] }))).toBe(
      "The company's agent policy doesn't let agents send webhooks to other systems or add to-dos, so this agent does nothing when it runs.",
    );
    expect(policyCardLine(agentPolicyVerdict(P(["webhook"]), { actions: [brief], needs_approval: true }))).toBeNull();
    expect(policyCardLine(agentPolicyVerdict(null, { actions: [brief, hook] }))).toBeNull();
    expect(policyCardLine(agentPolicyVerdict(P([]), { actions: [] }))).toBeNull();
  });
});

describe("one list of action kinds (drift guard)", () => {
  it("matches the kinds the agent schema accepts", () => {
    const schemaKinds = ActionZ.options.map((o) => (o.shape.kind as unknown as { value: string }).value);
    expect([...schemaKinds].sort()).toEqual([...AGENT_ACTION_KINDS].sort());
  });
  it("matches 0597's rss_agent_action_kinds_ok list", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/0597_company_agent_policy.sql"), "utf8");
    const m = /p <@ array\[([^\]]+)\]::text\[\]/.exec(sql);
    expect(m).not.toBeNull();
    const sqlKinds = m![1]!.split(",").map((x) => x.trim().replace(/^'|'$/g, ""));
    expect([...sqlKinds].sort()).toEqual([...AGENT_ACTION_KINDS].sort());
  });
});

describe("readAgentPolicy", () => {
  const db = (res: unknown, opts: { throws?: boolean } = {}) =>
    ({
      from: () => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "eq", "order"]) q[m] = () => q;
        q.limit = () => {
          if (opts.throws) throw new Error("socket");
          return Promise.resolve(res);
        };
        return q;
      },
    }) as never;
  it("the newest row is the policy; no row is no policy", async () => {
    expect(await readAgentPolicy(db({ data: [{ blocked_actions: ["webhook"], approval_actions: [], set_by: "a", created_at: "t" }], error: null }), "co1")).toEqual({ blocked: ["webhook"], approval: [], setAt: "t", setBy: "a" });
    expect(await readAgentPolicy(db({ data: [], error: null }), "co1")).toBeNull();
  });
  it("0597 not applied yet is no policy (nobody could have set one); any other failure is 'failed', never 'no policy'", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await readAgentPolicy(db({ data: null, error: { code: "42P01", message: "missing" } }), "co1")).toBeNull();
    expect(await readAgentPolicy(db({ data: null, error: { code: "57014", message: "timeout" } }), "co1")).toBe("failed");
    expect(await readAgentPolicy(db(null, { throws: true }), "co1")).toBe("failed");
    err.mockRestore();
  });
});
