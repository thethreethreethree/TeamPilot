import { describe, it, expect } from "vitest";
import { importConflicts } from "../importPlanner";
import type { ScheduleState } from "../types";
import type { GridEntry } from "../gridParser";

const shiftOn = (employeeName: string, date: string, start = "09:00", end = "17:00"): GridEntry =>
  ({ employeeName, date, rawCode: `${start}-${end}`, kind: "shift", times: { start, end } });
const empty = (): ScheduleState => ({ shifts: {}, timeOff: {}, availability: {}, coverageReqs: {} });

describe("importConflicts", () => {
  const roster = [
    { id: "e1", name: "Ana", status: "active" },
    { id: "e2", name: "Ben", status: "inactive" },
    { id: "e3", name: "Cy", status: "active" },
  ];

  it("flags a departed colleague and someone on approved time off, and nothing else", () => {
    const state = empty();
    state.timeOff["t1"] = { id: "t1", employeeId: "e1", type: "vacation", start: "2026-08-21", end: "2026-08-21", partial: false, status: "approved" };
    const out = importConflicts(
      [shiftOn("Ana", "2026-08-21"), shiftOn("Ana", "2026-08-22"), shiftOn("ben", "2026-08-21"), shiftOn("Cy", "2026-08-21"), shiftOn("New Hire", "2026-08-21")],
      roster, state,
    );
    expect(out).toEqual([
      { staffName: "Ana", date: "2026-08-21", reason: "time_off" },
      { staffName: "ben", date: "2026-08-21", reason: "inactive" },
    ]);
  });

  it("an overnight shift that runs into a day off is flagged; a request still pending is not", () => {
    const state = empty();
    state.timeOff["t1"] = { id: "t1", employeeId: "e3", type: "vacation", start: "2026-08-22", end: "2026-08-22", partial: false, status: "approved" };
    state.timeOff["t2"] = { id: "t2", employeeId: "e1", type: "vacation", start: "2026-08-21", end: "2026-08-21", partial: false, status: "requested" };
    const out = importConflicts([shiftOn("Cy", "2026-08-21", "22:00", "06:00"), shiftOn("Ana", "2026-08-21")], roster, state);
    expect(out).toEqual([{ staffName: "Cy", date: "2026-08-21", reason: "time_off" }]);
  });
});
