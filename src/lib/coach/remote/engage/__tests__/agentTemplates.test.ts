import { describe, it, expect } from "vitest";
import { z } from "zod";
import { AGENT_TEMPLATES } from "../agentTemplates";
import { ActionZ, TriggerZ } from "../agentSchema";

/** Agent templates (E8): each one is an agent the route would accept as it stands — the same schema, not a copy. */
const AgentZ = z.object({ name: z.string().trim().min(1).max(80), trigger: TriggerZ, actions: z.array(ActionZ).min(1).max(5) });

describe("agent templates", () => {
  it("the ones in the plan (E8's four, E11's meeting prep, E12's playbook fill, F27.1's three, C-AI-59's new lead, C-ENG-04's three, C-AI-60's turned at risk and account going quiet), each with its own key", () => {
    expect(AGENT_TEMPLATES.map((t) => t.key)).toEqual(["proposal_prep", "won_handoff", "close_in_7", "meeting_prep", "playbook_each_call", "gone_quiet", "lost_review", "close_in_30", "brief_each_call", "new_lead", "follow_up_after_call", "collateral_opened", "turned_at_risk", "account_disengaging", "meeting_booked"]);
    expect(new Set(AGENT_TEMPLATES.map((t) => t.key)).size).toBe(AGENT_TEMPLATES.length);
  });
  it.each(AGENT_TEMPLATES.map((t) => [t.name, t] as const))("%s passes the route's checks unchanged", (_n, t) => {
    const r = AgentZ.safeParse({ name: t.name, trigger: t.trigger, actions: t.actions });
    expect(r.success).toBe(true);
    expect(r.success && r.data.trigger).toEqual(t.trigger); // nothing stripped: what's shown is what's saved
  });
  // Gong builder 4: the call-outcome templates name only outcomes a trigger may carry, and a wrong one is refused.
  it("the call-outcome templates name known outcomes; an unknown outcome would be refused", () => {
    for (const t of AGENT_TEMPLATES.filter((x) => x.trigger.kind === "call_outcome")) expect(TriggerZ.safeParse(t.trigger).success).toBe(true);
    expect(AGENT_TEMPLATES.filter((x) => x.trigger.kind === "call_outcome")).toHaveLength(2);
    expect(TriggerZ.safeParse({ kind: "call_outcome", outcomes: ["promised"] }).success).toBe(false);
  });
  it("a broken template would be refused (the check can fail)", () => {
    expect(AgentZ.safeParse({ name: "x", trigger: { kind: "close_date_near", days: 0 }, actions: [] }).success).toBe(false);
  });
});
