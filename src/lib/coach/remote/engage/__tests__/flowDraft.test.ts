import { describe, it, expect } from "vitest";
import { parseFlowDraft } from "../flowDraft";

/** C-AI-30: a flow draft is checked by the flows route's own rules; bad steps are dropped and counted, never saved. */
describe("parseFlowDraft", () => {
  it("maps wait and unit to a delay and keeps bodies", () => {
    const d = parseFlowDraft(JSON.stringify({ name: "After the demo", steps: [
      { kind: "email", wait: 0, unit: "business_days", title: "Thanks, {first_name}", body: "Hi {first_name}," },
      { kind: "call", wait: 3, unit: "business_days", title: "Call {first_name}" },
    ] }));
    expect(d).toEqual({ name: "After the demo", dropped: 0, steps: [
      { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Thanks, {first_name}", body: "Hi {first_name}," },
      { kind: "call", delay: { amount: 3, unit: "business_days" }, title: "Call {first_name}" },
    ] });
  });
  it("drops steps the flows route would refuse and counts them", () => {
    const d = parseFlowDraft("```json\n" + JSON.stringify({ name: "X", steps: [
      { kind: "fax", wait: 1, unit: "hours", title: "a" },
      { kind: "email", wait: 31, unit: "business_days", title: "too late" },
      { kind: "task", wait: 1.5, unit: "hours", title: "half" },
      { kind: "task", wait: 2, unit: "weeks", title: "weeks" },
      { kind: "task", wait: 2, unit: "hours", title: "" },
      { kind: "linkedin", wait: 700, unit: "hours", title: "Connect" },
    ] }) + "\n```");
    expect(d?.steps.map((s) => s.title)).toEqual(["Connect"]);
    expect(d?.dropped).toBe(5);
  });
  it("null when nothing usable came back", () => {
    expect(parseFlowDraft("not json")).toBeNull();
    expect(parseFlowDraft(JSON.stringify({ name: "", steps: [{ kind: "call", wait: 0, unit: "hours", title: "a" }] }))).toBeNull();
    expect(parseFlowDraft(JSON.stringify({ name: "X", steps: [{ kind: "fax", wait: 0, unit: "hours", title: "a" }] }))).toBeNull();
  });
  it("at most 15 steps; the rest are counted as dropped", () => {
    const steps = Array.from({ length: 18 }, (_, i) => ({ kind: "task", wait: 1, unit: "business_days", title: `Step ${i + 1}` }));
    const d = parseFlowDraft(JSON.stringify({ name: "Long", steps }));
    expect(d?.steps).toHaveLength(15);
    expect(d?.dropped).toBe(3);
  });
});
