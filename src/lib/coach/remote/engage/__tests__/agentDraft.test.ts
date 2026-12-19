import { describe, it, expect } from "vitest";
import { AGENT_DRAFT_SYSTEM, agentDraftPrompt, parseAgentDraft, type DraftRefs } from "../agentDraft";

/**
 * Natural-language agents (C-AI-18). Pinned: the model sees trackers, flows and reps as T/F/R numbers, never ids; its
 * numbers are mapped back, and one that isn't on the list makes that part invalid — never a guessed id; the trigger
 * must pass TriggerZ (a stage trigger naming no stage or status is refused); actions must pass ActionZ, one of each,
 * at most 5, dropped ones counted; no surviving action is null.
 */
const T1 = "11111111-1111-4111-8111-111111111111";
const F1 = "22222222-2222-4222-8222-222222222222";
const R1 = "33333333-3333-4333-8333-333333333333";
const R2 = "44444444-4444-4444-8444-444444444444";
const refs: DraftRefs = { trackers: [{ id: T1, name: "Competitor" }], flows: [{ id: F1, name: "Post-demo" }], reps: [{ id: R1, name: "Dana" }, { id: R2, name: "Lee" }] };
const parse = (o: unknown) => parseAgentDraft(JSON.stringify(o), refs);

describe("agentDraftPrompt", () => {
  it("lists by number, never by id", () => {
    const p = agentDraftPrompt("tell me", refs);
    expect(p).toContain("T1: Competitor\n");
    expect(p).toContain("F1: Post-demo\n");
    expect(p).toContain("R1: Dana\nR2: Lee");
    expect(p).not.toContain(T1);
    expect(agentDraftPrompt("x", { trackers: [], flows: [], reps: [] })).toContain("Trackers:\n(none)");
  });
});

describe("parseAgentDraft", () => {
  it("maps tracker, reps and flow numbers to ids and keeps a valid agent", () => {
    const d = parse({
      name: " Competitor alert ",
      trigger: { kind: "tracker_heard", tracker: "T1", when: { min_amount: 5000, reps: ["R2", "r2", "R9"] } },
      actions: [{ kind: "notify", to: "rep" }, { kind: "add_to_flow", flow: "F1", role: "champion" }],
    });
    expect(d).toEqual({
      name: "Competitor alert",
      trigger: { kind: "tracker_heard", tracker_id: T1, when: { min_amount: 5000, reps: [R2] } },
      actions: [{ kind: "notify", to: "rep" }, { kind: "add_to_flow", flow_id: F1, role: "champion" }],
      dropped: 0,
      repsMissing: 1,
    });
  });
  it("a tracker not on the list: no agent (never a guessed id)", () => {
    expect(parse({ name: "x", trigger: { kind: "tracker_heard", tracker: "T2" }, actions: [{ kind: "brief" }] })).toBeNull();
    expect(parse({ name: "x", trigger: { kind: "tracker_heard", tracker_id: T1 }, actions: [{ kind: "brief" }] })).toBeNull();
  });
  it("a stage trigger naming neither a stage nor a status is refused; an unknown kind too", () => {
    expect(parse({ name: "x", trigger: { kind: "deal_stage" }, actions: [{ kind: "brief" }] })).toBeNull();
    expect(parse({ name: "x", trigger: { kind: "email_opened" }, actions: [{ kind: "brief" }] })).toBeNull();
    expect(parse({ name: "x", trigger: { kind: "deal_stage", label: "Proposal" }, actions: [{ kind: "brief" }] })?.trigger).toEqual({ kind: "deal_stage", label: "Proposal" });
  });
  it("reps none of which are on the list leave no reps condition, and are counted so the editor says so", () => {
    const d = parse({ name: "x", trigger: { kind: "call_linked", when: { reps: ["R7", "Dana"] } }, actions: [{ kind: "brief" }] });
    expect(d?.trigger).toEqual({ kind: "call_linked" });
    expect(d?.repsMissing).toBe(2);
  });
  it("bad, repeated or unknown-flow actions are dropped and counted; at most 5", () => {
    const d = parse({
      name: "x",
      trigger: { kind: "call_outcome", outcomes: ["meeting_booked"] },
      actions: [
        { kind: "brief" }, { kind: "brief" }, { kind: "add_to_flow", flow: "F4" }, { kind: "send_email" },
        { kind: "notify", to: "everyone" }, { kind: "todo", title: "Call back", due_days: 1 }, { kind: "playbook" }, { kind: "fields" },
        { kind: "webhook" }, { kind: "set_category", category: "commit", reason: "other" },
      ],
    })!;
    expect(d.actions.map((a) => a.kind)).toEqual(["brief", "todo", "playbook", "fields", "webhook"]);
    expect(d.dropped).toBe(5);
  });
  it("no action survives, or not JSON: null; no name: a placeholder", () => {
    expect(parse({ name: "x", trigger: { kind: "call_linked" }, actions: [{ kind: "nope" }] })).toBeNull();
    expect(parseAgentDraft("not json", refs)).toBeNull();
    expect(parse({ trigger: { kind: "call_linked" }, actions: [{ kind: "brief" }] })?.name).toBe("New agent");
  });
  it("C-DEAL-57: a described stage condition is kept with the trigger it combines with", () => {
    const d = parse({ name: "Competitor late", trigger: { kind: "tracker_heard", tracker: "T1", when: { stages: ["Proposal"] } }, actions: [{ kind: "notify", to: "owner" }] });
    expect(d?.trigger).toEqual({ kind: "tracker_heard", tracker_id: T1, when: { stages: ["Proposal"] } });
    expect(AGENT_DRAFT_SYSTEM).toMatch(/"stages": \["<stage name>"/);
  });
  it("0552: any of two conditions is kept; any over one condition, or a bad match, falls back to all; an unresolved rep never sinks the draft", () => {
    const two = parse({ name: "x", trigger: { kind: "call_linked", when: { min_amount: 9000, stages: ["Proposal"], match: "any" } }, actions: [{ kind: "brief" }] });
    expect(two?.trigger).toEqual({ kind: "call_linked", when: { min_amount: 9000, stages: ["Proposal"], match: "any" } });
    const one = parse({ name: "x", trigger: { kind: "call_linked", when: { min_amount: 9000, reps: ["R9"], match: "any" } }, actions: [{ kind: "brief" }] });
    expect(one?.trigger).toEqual({ kind: "call_linked", when: { min_amount: 9000 } });
    expect(one?.repsMissing).toBe(1);
    const bad = parse({ name: "x", trigger: { kind: "call_linked", when: { min_amount: 1, stages: ["Demo"], match: "either" } }, actions: [{ kind: "brief" }] });
    expect(bad?.trigger).toEqual({ kind: "call_linked", when: { min_amount: 1, stages: ["Demo"] } });
    const none = parse({ name: "x", trigger: { kind: "call_linked", when: { reps: ["R9"], match: "any" } }, actions: [{ kind: "brief" }] });
    expect(none?.trigger).toEqual({ kind: "call_linked" });
    expect(AGENT_DRAFT_SYSTEM).toMatch(/"match": "any"/);
  });
});
