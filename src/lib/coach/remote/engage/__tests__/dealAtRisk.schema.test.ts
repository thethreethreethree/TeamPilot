import { describe, it, expect } from "vitest";
import { TriggerZ } from "../agentSchema";
import { AGENT_DRAFT_SYSTEM, parseAgentDraft } from "../agentDraft";
import { AGENT_TEMPLATES } from "../agentTemplates";

/**
 * C-AI-60 (2027-01-02): the deal_at_risk trigger is its kind and conditions only, as rss_valid_agent (0608) allows: an
 * extra key is dropped, conditions are kept. A plain-language agent can be drafted onto it, and the ready-made agent
 * that uses it is one the schema accepts.
 */
describe("deal_at_risk trigger", () => {
  it("is its kind and conditions only", () => {
    expect(TriggerZ.parse({ kind: "deal_at_risk" })).toEqual({ kind: "deal_at_risk" });
    expect(TriggerZ.parse({ kind: "deal_at_risk", when: { min_amount: 10 } })).toEqual({ kind: "deal_at_risk", when: { min_amount: 10 } });
    expect(TriggerZ.parse({ kind: "deal_at_risk", level: "watch" })).toEqual({ kind: "deal_at_risk" });
  });
  it("the agent-draft prompt offers it and a draft using it is kept", () => {
    expect(AGENT_DRAFT_SYSTEM).toContain('{"kind": "deal_at_risk"}');
    const d = parseAgentDraft(JSON.stringify({ name: "At risk", trigger: { kind: "deal_at_risk" }, actions: [{ kind: "notify", to: "rep" }] }), { trackers: [], flows: [], reps: [] });
    expect(d?.trigger).toEqual({ kind: "deal_at_risk" });
  });
  it("has a ready-made agent the schema accepts", () => {
    const t = AGENT_TEMPLATES.find((x) => x.key === "turned_at_risk");
    expect(t?.trigger).toEqual({ kind: "deal_at_risk" });
    expect(TriggerZ.safeParse(t?.trigger).success).toBe(true);
  });
});
