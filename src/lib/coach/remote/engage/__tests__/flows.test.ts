import { test, describe, it, expect } from "vitest";
import assert from "node:assert/strict";
import { addBusinessDays, applyAction, checkSteps, connectRate, dueAfter, engageStats, fillTemplate, FlowError, outcomeAction, replayEnrolment } from "../flows";

test("steps: a valid flow passes; bad ones are refused", () => {
  assert.doesNotThrow(() => checkSteps([{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Intro" }]));
  assert.throws(() => checkSteps([]), FlowError);
  assert.throws(() => checkSteps([{ kind: "email", delay: { amount: 31, unit: "business_days" }, title: "x" }]), FlowError);
  assert.throws(() => checkSteps([{ kind: "fax" as never, delay: { amount: 1, unit: "hours" }, title: "x" }]), FlowError);
  // 0492 (C-ENG-02): a manual LinkedIn message step; it can't copy a manager (email only).
  assert.doesNotThrow(() => checkSteps([{ kind: "linkedin", delay: { amount: 1, unit: "business_days" }, title: "Connect with {first_name}", body: "Hi {first_name}" }]));
  assert.throws(() => checkSteps([{ kind: "linkedin", delay: { amount: 1, unit: "hours" }, title: "x", copy: "cc_manager" }]), FlowError);
  assert.throws(() => checkSteps([{ kind: "call", delay: { amount: 1, unit: "hours" }, title: " " }]), FlowError);
});

test("business days skip weekends; 0 moves a weekend to Monday", () => {
  assert.equal(addBusinessDays("2026-11-27T10:00:00Z", 1).slice(0, 10), "2026-11-30"); // Fri + 1 → Mon
  assert.equal(addBusinessDays("2026-11-28T10:00:00Z", 0).slice(0, 10), "2026-11-30"); // Sat → Mon
  assert.equal(addBusinessDays("2026-11-24T10:00:00Z", 3).slice(0, 10), "2026-11-27"); // Tue + 3 → Fri
});

test("due after: hours or business days from the step before", () => {
  assert.equal(dueAfter("2026-11-27T10:00:00Z", { kind: "call", delay: { amount: 4, unit: "hours" }, title: "x" }), "2026-11-27T14:00:00.000Z");
  assert.equal(dueAfter("2026-11-27T10:00:00Z", { kind: "call", delay: { amount: 2, unit: "business_days" }, title: "x" }).slice(0, 10), "2026-12-01");
});

test("enrolment: steps advance and finish; reply and meeting finish; opt-out removes; ended can't change", () => {
  assert.deepEqual(applyAction("active", 0, 3, "complete_step"), { state: "active", stepIndex: 1 });
  assert.deepEqual(applyAction("active", 2, 3, "complete_step"), { state: "finished", stepIndex: 3 });
  assert.deepEqual(applyAction("active", 1, 3, "replied"), { state: "finished", stepIndex: 1 });
  assert.deepEqual(applyAction("paused", 1, 3, "meeting_booked"), { state: "finished", stepIndex: 1 });
  assert.deepEqual(applyAction("active", 1, 3, "opted_out"), { state: "removed", stepIndex: 1 });
  assert.throws(() => applyAction("finished", 3, 3, "resume"), FlowError);
  assert.throws(() => applyAction("paused", 1, 3, "complete_step"), FlowError);
  assert.throws(() => applyAction("active", 1, 3, "resume"), FlowError);
});

test("outcomes: connect rate and what they do", () => {
  assert.equal(connectRate(["left_voicemail", "follow_up", "busy", "meeting_booked"]), 0.5);
  assert.equal(connectRate([]), null);
  assert.equal(connectRate(["unknown_key"]), null);
  assert.equal(outcomeAction("meeting_booked"), "meeting_booked");
  assert.equal(outcomeAction("opt_out"), "opted_out");
  assert.equal(outcomeAction("busy"), "complete_step");
});

test("templates fill, and an empty placeholder stays visible", () => {
  if (fillTemplate("Hi {first_name}, about {company}", { name: "Dana Smith", company: "Acme" }) !== "Hi Dana, about Acme") throw new Error("fill");
  if (fillTemplate("Hi {first_name} at {company}", { name: "Dana", company: null }) !== "Hi Dana at [company]") throw new Error("gap");
});
test("F24.3: {my_name} and {my_manager} fill from the sender's side; a missing one stays visible", () => {
  const vars = { name: "Dana Smith", company: "Acme", myName: "Rae Cole", myManager: "Mo Lee" };
  assert.equal(fillTemplate("Thanks, {my_name} (cc {my_manager})", vars), "Thanks, Rae Cole (cc Mo Lee)");
  assert.equal(fillTemplate("cc {my_manager}", { ...vars, myManager: null }), "cc [my_manager]");
  assert.equal(fillTemplate("cc {my_manager}", { ...vars, myManager: "  " }), "cc [my_manager]");
  assert.equal(fillTemplate("{my_boss} stays as typed", vars), "{my_boss} stays as typed");
});
test("replay: due from the step before; a stale or disallowed action is ignored", () => {
  const steps = [
    { kind: "email" as const, delay: { amount: 0, unit: "business_days" as const }, title: "Intro" },
    { kind: "call" as const, delay: { amount: 2, unit: "business_days" as const }, title: "Call" },
  ];
  const start = "2026-11-24T10:00:00Z";
  const r0 = replayEnrolment(steps, start, []);
  if (r0.stepIndex !== 0 || r0.state !== "active" || r0.dueAt?.slice(0, 10) !== "2026-11-24") throw new Error("r0");
  const r1 = replayEnrolment(steps, start, [{ stepIndex: 0, action: "complete_step", createdAt: "2026-11-25T09:00:00Z" }, { stepIndex: 0, action: "complete_step", createdAt: "2026-11-25T09:00:01Z" }]);
  if (r1.stepIndex !== 1 || r1.dueAt?.slice(0, 10) !== "2026-11-27") throw new Error("r1 " + JSON.stringify(r1));
  const r2 = replayEnrolment(steps, start, [{ stepIndex: 0, action: "resume", createdAt: "2026-11-25T09:00:00Z" }, { stepIndex: 0, action: "replied", createdAt: "2026-11-26T09:00:00Z" }]);
  if (r2.state !== "finished" || r2.dueAt !== null) throw new Error("r2");
});

test("a step done in the instant a pause landed counts; the flow stays paused, then a resume carries on (review 2026-12-20)", () => {
  const steps = [
    { kind: "email" as const, delay: { amount: 0, unit: "business_days" as const }, title: "Intro" },
    { kind: "call" as const, delay: { amount: 2, unit: "business_days" as const }, title: "Call" },
  ];
  const start = "2026-11-24T10:00:00Z";
  const pause = { stepIndex: 0, action: "pause" as const, createdAt: "2026-11-25T09:00:00Z" };
  const raced = { stepIndex: 0, action: "complete_step" as const, createdAt: "2026-11-25T09:00:00.100Z" };
  expect(replayEnrolment(steps, start, [pause, raced])).toMatchObject({ state: "paused", stepIndex: 1, dueAt: null });
  // Resumed, the next step is due from the raced finish; done again, the flow finishes.
  const resume = { stepIndex: 1, action: "resume" as const, createdAt: "2026-11-26T09:00:00Z" };
  expect(replayEnrolment(steps, start, [pause, raced, resume])).toMatchObject({ state: "active", stepIndex: 1 });
  expect(replayEnrolment(steps, start, [pause, raced, resume, { stepIndex: 1, action: "complete_step", createdAt: "2026-11-27T09:00:00Z" }])).toMatchObject({ state: "finished" });
  // The last step done during a pause finishes the flow, as the Today view (0555) already counts it.
  expect(replayEnrolment(steps.slice(0, 1), start, [pause, raced])).toMatchObject({ state: "finished" });
  // The route's own rule is unchanged: a paused step can't be done from the screen.
  expect(() => applyAction("paused", 0, 2, "complete_step")).toThrow(FlowError);
});

test("engage stats: per flow, connect rate from outcomes, meetings and replies", () => {
  const en = [{ id: "e1", flowId: "f1", repId: "a" }, { id: "e2", flowId: "f1", repId: "b" }];
  const acts = [
    { enrolmentId: "e1", flowId: "f1", repId: "a", stepKind: "email" as const, action: "complete_step" as const, outcome: null },
    { enrolmentId: "e1", flowId: "f1", repId: "a", stepKind: "call" as const, action: "complete_step" as const, outcome: "left_voicemail" },
    { enrolmentId: "e2", flowId: "f1", repId: "b", stepKind: "call" as const, action: "meeting_booked" as const, outcome: "meeting_booked" },
    { enrolmentId: "e2", flowId: "f1", repId: "b", stepKind: null, action: "replied" as const, outcome: null },
  ];
  const [f] = engageStats(acts, en, "flow");
  if (!f || f.people !== 2 || f.stepsDone !== 3 || f.emails !== 1 || f.calls !== 2 || f.meetings !== 1 || f.replies !== 1 || f.connectRate !== 0.5) throw new Error(JSON.stringify(f));
  const byRep = engageStats(acts, en, "rep");
  if (byRep.length !== 2) throw new Error("rep rows");
});

/** 0425 (F26.3): a snooze puts the current step off; doing the step ends it; it never brings a step forward. */
describe("snooze", () => {
  const steps = [
    { kind: "call" as const, delay: { amount: 0, unit: "hours" as const }, title: "Call" },
    { kind: "email" as const, delay: { amount: 2, unit: "hours" as const }, title: "Mail" },
  ];
  const start = "2026-11-24T10:00:00.000Z";
  it("makes the current step due at the snooze time", () => {
    const r = replayEnrolment(steps, start, [{ stepIndex: 0, action: "snooze", createdAt: "2026-11-24T11:00:00Z", snoozeUntil: "2026-11-25T11:00:00Z" }]);
    expect(r).toEqual({ state: "active", stepIndex: 0, dueAt: "2026-11-25T11:00:00.000Z", snoozedUntil: "2026-11-25T11:00:00.000Z" });
  });
  it("the latest snooze on the step wins", () => {
    const r = replayEnrolment(steps, start, [
      { stepIndex: 0, action: "snooze", createdAt: "2026-11-24T11:00:00Z", snoozeUntil: "2026-12-01T11:00:00Z" },
      { stepIndex: 0, action: "snooze", createdAt: "2026-11-24T12:00:00Z", snoozeUntil: "2026-11-25T12:00:00Z" },
    ]);
    expect(r.dueAt).toBe("2026-11-25T12:00:00.000Z");
  });
  it("ends when the step is done: the next step is due on its own schedule", () => {
    const r = replayEnrolment(steps, start, [
      { stepIndex: 0, action: "snooze", createdAt: "2026-11-24T11:00:00Z", snoozeUntil: "2026-11-27T11:00:00Z" },
      { stepIndex: 0, action: "complete_step", createdAt: "2026-11-25T09:00:00Z" },
    ]);
    expect(r).toEqual({ state: "active", stepIndex: 1, dueAt: "2026-11-25T11:00:00.000Z", snoozedUntil: null });
  });
  it("a snooze shorter than the wait changes nothing; one on a stale step is ignored", () => {
    const short = replayEnrolment(steps, start, [
      { stepIndex: 0, action: "complete_step", createdAt: "2026-11-25T09:00:00Z" },
      { stepIndex: 1, action: "snooze", createdAt: "2026-11-25T09:30:00Z", snoozeUntil: "2026-11-25T10:00:00Z" },
    ]);
    expect(short).toMatchObject({ dueAt: "2026-11-25T11:00:00.000Z", snoozedUntil: null });
    const stale = replayEnrolment(steps, start, [
      { stepIndex: 0, action: "complete_step", createdAt: "2026-11-25T09:00:00Z" },
      { stepIndex: 0, action: "snooze", createdAt: "2026-11-25T09:30:00Z", snoozeUntil: "2026-11-30T10:00:00Z" },
    ]);
    expect(stale.snoozedUntil).toBeNull();
  });
  it("only an active step can be snoozed", () => {
    expect(() => applyAction("paused", 0, 2, "snooze")).toThrow(FlowError);
    expect(applyAction("active", 1, 2, "snooze")).toEqual({ state: "active", stepIndex: 1 });
  });
});

import { stepStats, STEP_PEOPLE_CAP } from "../flows";
/** Phase 20c (F26.9): per-step counts are activities; each count lists the people behind it, each once, up to 200. */
describe("stepStats", () => {
  const steps = [
    { kind: "email" as const, delay: { amount: 0, unit: "hours" as const }, title: "Mail" },
    { kind: "call" as const, delay: { amount: 1, unit: "business_days" as const }, title: "Call" },
  ];
  it("counts activities per step, with the people behind each count", () => {
    const s = stepStats(steps, [
      { enrolmentId: "a", stepIndex: 0, action: "complete_step", outcome: null },
      { enrolmentId: "b", stepIndex: 0, action: "skip_step", outcome: null },
      { enrolmentId: "a", stepIndex: 1, action: "complete_step", outcome: "follow_up" },
      { enrolmentId: "a", stepIndex: 1, action: "complete_step", outcome: "busy" },
      { enrolmentId: "c", stepIndex: 1, action: "meeting_booked", outcome: "meeting_booked" },
      { enrolmentId: "d", stepIndex: 1, action: "replied", outcome: null },
      { enrolmentId: "e", stepIndex: 1, action: "snooze", outcome: null },
      { enrolmentId: "z", stepIndex: 7, action: "complete_step", outcome: null }, // a step the flow doesn't have
    ]);
    expect(s[0]).toMatchObject({ index: 0, kind: "email", done: 1, skipped: 1, calls: 0, connectRate: null });
    expect(s[0]!.people.done.ids).toEqual(["a"]);
    expect(s[0]!.people.skipped.ids).toEqual(["b"]);
    expect(s[1]).toMatchObject({ done: 3, calls: 3, connected: 2, meetings: 1, replied: 1 });
    expect(s[1]!.connectRate).toBeCloseTo(2 / 3);
    expect(s[1]!.people.done.ids).toEqual(["a", "c"]); // two activities by "a", listed once
    expect(s[1]!.people.connected.ids).toEqual(["a", "c"]);
    expect(s[1]!.people.replied.ids).toEqual(["d"]);
  });
  it("lists at most 200 people per count and says the list was cut", () => {
    const acts = Array.from({ length: STEP_PEOPLE_CAP + 5 }, (_, i) => ({ enrolmentId: `p${i}`, stepIndex: 0, action: "skip_step" as const, outcome: null }));
    const s = stepStats(steps, acts);
    expect(s[0]!.skipped).toBe(STEP_PEOPLE_CAP + 5);
    expect(s[0]!.people.skipped.ids).toHaveLength(STEP_PEOPLE_CAP);
    expect(s[0]!.people.skipped.more).toBe(true);
  });
});
