import { describe, it, expect } from "vitest";
import { TriggerZ } from "../agentSchema";
import { AGENT_DRAFT_SYSTEM, parseAgentDraft } from "../agentDraft";

/**
 * Cross-exam round 53: the collateral_opened trigger (0606) is its kind and conditions only, as rss_valid_agent allows:
 * an extra key is dropped here, as on every kind, so it never reaches the database (which would refuse it, a 500), and
 * conditions are kept. A
 * plain-language agent can be drafted onto it: the draft prompt names the kind, and a draft that uses it is kept.
 */
describe("collateral_opened trigger", () => {
  it("is its kind and conditions only", () => {
    expect(TriggerZ.parse({ kind: "collateral_opened" })).toEqual({ kind: "collateral_opened" });
    expect(TriggerZ.parse({ kind: "collateral_opened", when: { min_amount: 10 } })).toEqual({ kind: "collateral_opened", when: { min_amount: 10 } });
    expect(TriggerZ.parse({ kind: "collateral_opened", link: "x" })).toEqual({ kind: "collateral_opened" });
  });
  it("the agent-draft prompt offers it and a draft using it is kept", () => {
    expect(AGENT_DRAFT_SYSTEM).toContain('{"kind": "collateral_opened"}');
    const d = parseAgentDraft(JSON.stringify({ name: "Opened", trigger: { kind: "collateral_opened" }, actions: [{ kind: "notify", to: "rep" }] }), { trackers: [], flows: [], reps: [] });
    expect(d?.trigger).toEqual({ kind: "collateral_opened" });
  });
});
