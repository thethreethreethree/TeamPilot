import { describe, it, expect } from "vitest";
import { validateScheduleEvent } from "../eventSchema";

/**
 * The append boundary rejects malformed events BEFORE they reach the immutable log (build plan:
 * "validate before append; never write an unvalidated object"). A bad payload can never become an
 * event that later corrupts a replay.
 */

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

describe("validateScheduleEvent — append-boundary guard", () => {
  it("accepts a well-formed SHIFT_DEFINED", () => {
    const r = validateScheduleEvent("SHIFT_DEFINED", {
      shiftId: U1, date: "2026-08-21", start: "09:00", end: "17:00", requiredHeadcount: 2,
    });
    expect(r.ok).toBe(true);
  });

  it("rejects an unknown event type", () => {
    const r = validateScheduleEvent("MAKE_COFFEE", { shiftId: U1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]).toMatch(/unknown event type/i);
  });

  it("rejects SHIFT_DEFINED missing requiredHeadcount", () => {
    const r = validateScheduleEvent("SHIFT_DEFINED", { shiftId: U1, date: "2026-08-21", start: "09:00", end: "17:00" });
    expect(r.ok).toBe(false);
  });

  it("rejects a non-HH:mm time", () => {
    const r = validateScheduleEvent("SHIFT_DEFINED", { shiftId: U1, date: "2026-08-21", start: "9:00", end: "17:00", requiredHeadcount: 1 });
    expect(r.ok).toBe(false);
  });

  it("rejects a non-uuid id", () => {
    const r = validateScheduleEvent("EMPLOYEE_ASSIGNED", { shiftId: "S1", employeeId: "E1" });
    expect(r.ok).toBe(false);
  });

  it("accepts a valid TIMEOFF_REQUESTED but rejects an out-of-vocabulary type", () => {
    expect(validateScheduleEvent("TIMEOFF_REQUESTED", { timeOffId: U1, employeeId: U2, type: "vacation", start: "2026-08-21", end: "2026-08-22" }).ok).toBe(true);
    expect(validateScheduleEvent("TIMEOFF_REQUESTED", { timeOffId: U1, employeeId: U2, type: "holiday", start: "2026-08-21", end: "2026-08-22" }).ok).toBe(false);
  });

  it("refuses a TIMEOFF_REQUESTED whose last day is before its first; a one-day range is fine", () => {
    const r = validateScheduleEvent("TIMEOFF_REQUESTED", { timeOffId: U1, employeeId: U2, type: "vacation", start: "2026-08-22", end: "2026-08-21" });
    expect(r.ok).toBe(false);
    expect(validateScheduleEvent("TIMEOFF_REQUESTED", { timeOffId: U1, employeeId: U2, type: "vacation", start: "2026-08-21", end: "2026-08-21" }).ok).toBe(true);
  });

  it("accepts COVERAGE_REQ_DEFINED with role minimums", () => {
    const r = validateScheduleEvent("COVERAGE_REQ_DEFINED", { requirementId: U1, appliesTo: "day", minHeadcount: 3, minByRole: { nurse: 1 } });
    expect(r.ok).toBe(true);
  });

  it("strips nothing but reports the field path on failure", () => {
    const r = validateScheduleEvent("COVERAGE_REQ_DEFINED", { requirementId: U1, appliesTo: "planet", minHeadcount: 3 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.join(" ")).toMatch(/appliesTo/);
  });
});

describe("validateScheduleEvent — AVAILABILITY_SET is bounded before it is kept forever (2026-12-15)", () => {
  const set = (weekly: unknown, unavailableDates?: unknown) =>
    validateScheduleEvent("AVAILABILITY_SET", { employeeId: U1, weekly, ...(unavailableDates ? { unavailableDates } : {}) });
  it("accepts the editor's shape, and two windows on one day", () => {
    expect(set([{ dayOfWeek: 1, from: "09:00", to: "17:00" }], ["2026-12-24"]).ok).toBe(true);
    expect(set([{ dayOfWeek: 1, from: "08:00", to: "12:00" }, { dayOfWeek: 1, from: "13:00", to: "17:00" }]).ok).toBe(true);
  });
  it("refuses a window that ends before it starts, or that starts and ends at once", () => {
    expect(set([{ dayOfWeek: 1, from: "17:00", to: "09:00" }]).ok).toBe(false);
    expect(set([{ dayOfWeek: 1, from: "09:00", to: "09:00" }]).ok).toBe(false);
  });
  it("refuses more than 28 windows or more than 366 days off", () => {
    expect(set(Array.from({ length: 29 }, (_, i) => ({ dayOfWeek: i % 7, from: "09:00", to: "10:00" }))).ok).toBe(false);
    const days = Array.from({ length: 367 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
    expect(set([], days).ok).toBe(false);
    expect(set([], days.slice(0, 366)).ok).toBe(true);
  });
});

describe("validateScheduleEvent — headcounts and roles have a ceiling (2026-12-15)", () => {
  const shift = (extra: Record<string, unknown>) =>
    validateScheduleEvent("SHIFT_DEFINED", { shiftId: U1, date: "2026-08-21", start: "09:00", end: "17:00", requiredHeadcount: 2, ...extra });
  it("accepts ordinary counts and roles", () => {
    expect(shift({ requiredHeadcount: 1000, requiredByRole: { Cook: 2, Server: 4 } }).ok).toBe(true);
  });
  it("refuses an absurd headcount, a long role name, or more than 50 roles", () => {
    expect(shift({ requiredHeadcount: 1001 }).ok).toBe(false);
    expect(shift({ requiredByRole: { ["x".repeat(61)]: 1 } }).ok).toBe(false);
    expect(shift({ requiredByRole: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`r${i}`, 1])) }).ok).toBe(false);
  });
});

