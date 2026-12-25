import { describe, it, expect } from "vitest";
import { evaluateChange } from "../authority";
import { buildEvalContext } from "../evalContext";
import type { Employee, ScheduleEvent } from "../types";

/**
 * Cross-exam round 28. The shift builder now keeps ONE shift id across presses after a lost answer, and the form can be
 * edited between presses (date/start/end). The second press re-sends SHIFT_DEFINED (moving the shift) and then
 * EMPLOYEE_ASSIGNED for someone the lost press already put on it. The authority now skips ALL judgment for someone
 * already on the shift, so the person lands double-booked / on approved time off with no refusal.
 */
const emp = (id: string): Employee => ({ id, companyId: "c1", name: id, role: "nurse", employmentType: "full_time", skills: [], certifications: [], maxHoursWeek: 40, minHoursWeek: 0, status: "active" });
let seq = 0;
const ev = (type: string, payload: Record<string, unknown>): ScheduleEvent =>
  ({ id: `e${++seq}`, companyId: "c1", type, payload, seq, createdAt: "2026-12-24T00:00:00Z", actorId: "m" }) as unknown as ScheduleEvent;

describe("re-sent assignment after the builder moved the shift (cross-exam 28)", () => {
  it("a re-sent assign onto a shift MOVED onto another of their shifts is still refused as double-booked", () => {
    const events = [
      ev("SHIFT_DEFINED", { shiftId: "S2", date: "2026-12-29", start: "09:00", end: "17:00", requiredHeadcount: 1 }),
      ev("EMPLOYEE_ASSIGNED", { shiftId: "S2", employeeId: "a" }),
      // press 1 (answer lost): S1 on Monday, a assigned
      ev("SHIFT_DEFINED", { shiftId: "S1", date: "2026-12-28", start: "09:00", end: "17:00", requiredHeadcount: 1 }),
      ev("EMPLOYEE_ASSIGNED", { shiftId: "S1", employeeId: "a" }),
      // press 2 after the manager changed the date to Tuesday: same id, redefined onto S2's time
      ev("SHIFT_DEFINED", { shiftId: "S1", date: "2026-12-29", start: "09:00", end: "17:00", requiredHeadcount: 1 }),
    ];
    const ctx = buildEvalContext({ events, employees: [emp("a")] });
    const v = evaluateChange({ kind: "assign", shiftId: "S1", employeeId: "a" }, ctx);
    expect(v.approvable).toBe(false);
    expect(v.violations.map((x) => x.kind)).toContain("double_booked");
  });

  it("a re-sent assign onto a shift MOVED into approved time off is still refused", () => {
    const events = [
      ev("TIMEOFF_REQUESTED", { timeOffId: "t1", employeeId: "a", type: "vacation", start: "2026-12-29", end: "2026-12-29" }),
      ev("TIMEOFF_APPROVED", { timeOffId: "t1" }),
      ev("SHIFT_DEFINED", { shiftId: "S1", date: "2026-12-28", start: "09:00", end: "17:00", requiredHeadcount: 1 }),
      ev("EMPLOYEE_ASSIGNED", { shiftId: "S1", employeeId: "a" }),
      ev("SHIFT_DEFINED", { shiftId: "S1", date: "2026-12-29", start: "09:00", end: "17:00", requiredHeadcount: 1 }),
    ];
    const ctx = buildEvalContext({ events, employees: [emp("a")] });
    const v = evaluateChange({ kind: "assign", shiftId: "S1", employeeId: "a" }, ctx);
    expect(v.approvable).toBe(false);
  });

  it("control: the same assign on a FRESH shift id (the old builder) is refused as double-booked", () => {
    const events = [
      ev("SHIFT_DEFINED", { shiftId: "S2", date: "2026-12-29", start: "09:00", end: "17:00", requiredHeadcount: 1 }),
      ev("EMPLOYEE_ASSIGNED", { shiftId: "S2", employeeId: "a" }),
      ev("SHIFT_DEFINED", { shiftId: "S3", date: "2026-12-29", start: "09:00", end: "17:00", requiredHeadcount: 1 }),
    ];
    const ctx = buildEvalContext({ events, employees: [emp("a")] });
    expect(evaluateChange({ kind: "assign", shiftId: "S3", employeeId: "a" }, ctx).approvable).toBe(false);
  });
});
