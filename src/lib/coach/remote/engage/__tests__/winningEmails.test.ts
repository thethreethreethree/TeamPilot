import { describe, expect, it } from "vitest";
import { MIN_SENT, winningEmails } from "../winningEmails";
import type { Step } from "../flows";

const email = (title: string): Step => ({ kind: "email", delay: { amount: 0, unit: "hours" }, title, body: `${title} body` });
const call: Step = { kind: "call", delay: { amount: 0, unit: "hours" }, title: "Call" };
const flows = [
  { id: "f1", name: "After call", steps: [email("Recap"), call, email("Bump")] },
  { id: "f2", name: "Cold", steps: [email("Intro")] },
];
const enrol = (n: number, flowId: string) => Array.from({ length: n }, (_, i) => ({ id: `${flowId}-e${i}`, flowId, prospectId: `${flowId}-d${i}` }));
const T0 = "2026-11-01T10:00:00Z";
const T1 = "2026-11-02T10:00:00Z";

describe("winningEmails (C-ENG-48)", () => {
  const ens = [...enrol(12, "f1"), ...enrol(10, "f2")];
  const acts = [
    ...ens.filter((e) => e.flowId === "f1").map((e) => ({ enrolmentId: e.id, stepIndex: 0, action: "complete_step" as const, at: T0 })),
    ...ens.filter((e) => e.flowId === "f1").map((e) => ({ enrolmentId: e.id, stepIndex: 1, action: "complete_step" as const, at: T0 })), // a call: not an email
    ...ens.filter((e) => e.flowId === "f1").slice(0, 3).map((e) => ({ enrolmentId: e.id, stepIndex: 2, action: "complete_step" as const, at: T0 })), // too few sends
    ...ens.filter((e) => e.flowId === "f2").map((e) => ({ enrolmentId: e.id, stepIndex: 0, action: "complete_step" as const, at: T1 })),
    { enrolmentId: "f1-e0", stepIndex: 0, action: "replied" as const, at: T1 },
    { enrolmentId: "f2-e0", stepIndex: 0, action: "replied" as const, at: T0 }, // before the send: doesn't count
    { enrolmentId: "f2-e1", stepIndex: 0, action: "complete_step" as const, at: T1 }, // repeated: one send
  ];
  const won = new Set(["f1-d1", "f2-d0", "f2-d1", "f2-d2"]);
  it("ranks email steps sent enough times by won share, then replies, with their text", () => {
    const r = winningEmails(flows, ens, acts, won);
    expect(r.considered).toBe(3);
    expect(r.emails.map((e) => [e.flowName, e.title, e.sent, e.replied, e.won])).toEqual([
      ["Cold", "Intro", 10, 0, 3],
      ["After call", "Recap", 12, 1, 1],
    ]);
    expect(r.emails[0]!.body).toBe("Intro body");
  });
  it("a step with nothing after it, or sent fewer than the minimum, isn't suggested", () => {
    const r = winningEmails(flows, ens, acts.filter((a) => a.action === "complete_step"), new Set());
    expect(r.emails).toEqual([]);
    expect(MIN_SENT).toBe(10);
  });
});
