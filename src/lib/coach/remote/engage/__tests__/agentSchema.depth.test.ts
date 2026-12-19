import { describe, it, expect } from "vitest";
import { ActionZ, TriggerZ } from "../agentSchema";

/**
 * 0469: the route's zod mirror of rss_valid_agent. Pinned: "when" survives on every trigger (zod drops undeclared keys,
 * which would save an agent without its conditions), bad conditions are refused, and the new trigger/action shapes.
 */
const R = "11111111-1111-4111-8111-111111111111";
describe("agent schema depth", () => {
  it.each(["deal_gone_quiet", "next_call_tomorrow", "call_linked", "contact_added"])("%s keeps its conditions", (kind) => {
    const r = TriggerZ.safeParse({ kind, when: { min_amount: 10, reps: [R] } });
    expect(r.success && r.data).toEqual({ kind, when: { min_amount: 10, reps: [R] } });
  });
  it("keeps conditions on the triggers with fields too", () => {
    expect(TriggerZ.parse({ kind: "close_date_near", days: 7, when: { reps: [R] } })).toEqual({ kind: "close_date_near", days: 7, when: { reps: [R] } });
    expect(TriggerZ.parse({ kind: "field_changed", field: "close_date", when: { min_amount: 0 } })).toEqual({ kind: "field_changed", field: "close_date", when: { min_amount: 0 } });
  });
  it.each([
    [{}, "empty"],
    [{ min_amount: -1 }, "negative"],
    [{ min_amount: "5" }, "text"],
    [{ reps: [] }, "no reps"],
    [{ reps: ["nope"] }, "not an id"],
    [{ min_amount: 1, region: "EU" }, "unknown key"],
    [{ match: "any" }, "match alone"],
    [{ min_amount: 1, match: "either" }, "bad match"],
  ] as Array<[unknown, string]>)("refuses a bad condition (%j)", (when) => {
    expect(TriggerZ.safeParse({ kind: "call_linked", when }).success).toBe(false);
  });
  it("0552 match: all or any is kept beside a condition", () => {
    expect(TriggerZ.parse({ kind: "call_linked", when: { min_amount: 1, reps: [R], match: "any" } })).toEqual({ kind: "call_linked", when: { min_amount: 1, reps: [R], match: "any" } });
    expect(TriggerZ.safeParse({ kind: "call_linked", when: { stages: ["Demo"], match: "all" } }).success).toBe(true);
  });
  it("contact and field triggers: valid and invalid", () => {
    expect(TriggerZ.safeParse({ kind: "contact_added", role: "champion" }).success).toBe(true);
    expect(TriggerZ.safeParse({ kind: "contact_added", role: "removed" }).success).toBe(false);
    expect(TriggerZ.safeParse({ kind: "field_changed", field: "amount" }).success).toBe(true);
    expect(TriggerZ.safeParse({ kind: "field_changed", field: "stage" }).success).toBe(false);
    expect(TriggerZ.safeParse({ kind: "field_changed" }).success).toBe(false);
    // 0550: a company field by its id, the id only with "custom" and always with it.
    expect(TriggerZ.safeParse({ kind: "field_changed", field: "custom", field_id: "budget-ab12cd" }).success).toBe(true);
    expect(TriggerZ.safeParse({ kind: "field_changed", field: "custom" }).success).toBe(false);
    expect(TriggerZ.safeParse({ kind: "field_changed", field: "amount", field_id: "budget-ab12cd" }).success).toBe(false);
    expect(TriggerZ.safeParse({ kind: "field_changed", field: "custom", field_id: "Budget!" }).success).toBe(false);
  });
  it("set_category: the fixed lists only", () => {
    expect(ActionZ.safeParse({ kind: "set_category", category: "commit", reason: "budget_approved" }).success).toBe(true);
    expect(ActionZ.safeParse({ kind: "set_category", category: "upside", reason: "other" }).success).toBe(false);
    expect(ActionZ.safeParse({ kind: "set_category", category: "commit", reason: "gut_feel" }).success).toBe(false);
    expect(ActionZ.safeParse({ kind: "set_category", category: "commit" }).success).toBe(false);
  });
  it("0471: the fields action is its kind alone", () => {
    expect(ActionZ.parse({ kind: "fields" })).toEqual({ kind: "fields" });
  });
});

describe("0505 comment_tagged (C-CI-85)", () => {
  it("a tag is saved lower case without its '#', and keeps its conditions", () => {
    const r = TriggerZ.safeParse({ kind: "comment_tagged", tag: " #SupportTicket ", when: { min_amount: 10 } });
    expect(r.success && r.data).toEqual({ kind: "comment_tagged", tag: "supportticket", when: { min_amount: 10 } });
  });
  it("refused: no tag, an empty tag, spaces, letters outside a-z, more than 40", () => {
    for (const tag of [undefined, "", "#", "two words", "élan", "x".repeat(41)]) {
      expect(TriggerZ.safeParse({ kind: "comment_tagged", tag }).success).toBe(false);
    }
  });
  it("0506: stages are a condition on any trigger, trimmed; empty, blank, too many or too long are refused", () => {
    const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    expect(TriggerZ.parse({ kind: "tracker_heard", tracker_id: T, when: { stages: [" Proposal "] } })).toEqual({ kind: "tracker_heard", tracker_id: T, when: { stages: ["Proposal"] } });
    for (const stages of [[], ["  "], ["x".repeat(61)], Array.from({ length: 21 }, (_, i) => `S${i}`)]) expect(TriggerZ.safeParse({ kind: "call_linked", when: { stages } }).success).toBe(false);
  });
  it("0507: an on-demand action names an agent by id and nothing else", () => {
    expect(ActionZ.safeParse({ kind: "on_demand", agent_id: "22222222-2222-4222-8222-222222222222" }).success).toBe(true);
    expect(ActionZ.safeParse({ kind: "on_demand" }).success).toBe(false);
    expect(ActionZ.safeParse({ kind: "on_demand", agent_id: "nope" }).success).toBe(false);
  });
});
