import { describe, it, expect } from "vitest";
import { TriggerZ } from "../agentSchema";
import { AGENT_DRAFT_SYSTEM, parseAgentDraft } from "../agentDraft";
import { AGENT_TEMPLATES } from "../agentTemplates";

/**
 * C-AI-60 accounts (2027-01-02): the account_disengaging trigger is its kind and conditions only, as rss_valid_agent
 * (0628) allows: an extra key is dropped, conditions are kept. A plain-language agent can be drafted onto it, and the
 * ready-made agent that uses it is one the schema accepts.
 */
describe("account_disengaging trigger", () => {
  it("is its kind and conditions only", () => {
    expect(TriggerZ.parse({ kind: "account_disengaging" })).toEqual({ kind: "account_disengaging" });
    expect(TriggerZ.parse({ kind: "account_disengaging", when: { min_amount: 10 } })).toEqual({ kind: "account_disengaging", when: { min_amount: 10 } });
    expect(TriggerZ.parse({ kind: "account_disengaging", account_id: "x" })).toEqual({ kind: "account_disengaging" });
  });
  it("the agent-draft prompt offers it and a draft using it is kept", () => {
    expect(AGENT_DRAFT_SYSTEM).toContain('{"kind": "account_disengaging"}');
    const d = parseAgentDraft(JSON.stringify({ name: "Quiet account", trigger: { kind: "account_disengaging" }, actions: [{ kind: "notify", to: "rep" }] }), { trackers: [], flows: [], reps: [] });
    expect(d?.trigger).toEqual({ kind: "account_disengaging" });
  });
  it("has a ready-made agent the schema accepts", () => {
    const t = AGENT_TEMPLATES.find((x) => x.key === "account_disengaging");
    expect(t?.trigger).toEqual({ kind: "account_disengaging" });
    expect(TriggerZ.safeParse(t?.trigger).success).toBe(true);
  });
});
