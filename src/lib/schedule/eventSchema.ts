/**
 * Schedule event payload validation (Phase 1). Every event is validated against its type's schema
 * at the append boundary BEFORE it is written (build plan: "validates + appends; never mutates";
 * and section 5's rule that even a human/LLM-originated request is a proposal validated against a
 * schema before it becomes an event). An invalid payload is rejected with a real error — never
 * written and never silently coerced.
 */
import { z } from "zod";
import { SCHEDULE_EVENT_TYPES, type ScheduleEventType } from "./types";
import { isRealDate } from "./constraints";

const id = z.string().uuid();
// Regex-shaped AND a real calendar date — the regex alone lets 2026-02-30 / 2026-13-45 through, and a shift
// or time-off on a non-existent day is bad data. Enforced HERE at the event boundary so every path is covered.
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD").refine(isRealDate, "not a real calendar date");
/** A real calendar day (YYYY-MM-DD). Shared so a route's request check and the event check cannot drift. */
export const calendarDaySchema = isoDate;
/** True when a time-off range ends on or after the day it starts. A range that ends first covers no day: it would
 *  be recorded forever (events are append-only) and show no coverage impact, so it is refused at every entry. */
export function timeOffRangeInOrder(r: { start: string; end: string }): boolean {
  return r.end >= r.start;
}
export const TIME_OFF_RANGE_MESSAGE = "The last day off can't be before the first day.";
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:mm");
// Bounded (2026-12-15): events are kept for good, and a headcount or role list had no ceiling. 1,000 people on one
// shift and 50 roles are far past any team on the product; a role name is a label.
const headcount = z.number().int().nonnegative().max(1000);
const roleCounts = z
  .record(z.string().trim().min(1).max(60), headcount)
  .refine((r) => Object.keys(r).length <= 50, { message: "Up to 50 roles." });
const timeOffType = z.enum(["vacation", "sick", "personal", "day_off"]);

const PAYLOADS: Record<ScheduleEventType, z.ZodType> = {
  SHIFT_DEFINED: z.object({
    shiftId: id,
    date: isoDate,
    start: hhmm,
    end: hhmm,
    requiredHeadcount: headcount,
    requiredByRole: roleCounts.optional(),
  }),
  SHIFT_PUBLISHED: z.object({ shiftId: id }),
  SHIFT_UNPUBLISHED: z.object({ shiftId: id }),
  // Tombstone: cancel a shift (the projector deletes it + its assignments). Corrections stay append-only;
  // used by shift-cancel and by replace-the-week re-import (supersede the imported range).
  SHIFT_CANCELLED: z.object({ shiftId: id }),
  EMPLOYEE_ASSIGNED: z.object({ shiftId: id, employeeId: id }),
  EMPLOYEE_UNASSIGNED: z.object({ shiftId: id, employeeId: id }),
  TIMEOFF_REQUESTED: z.object({
    timeOffId: id,
    employeeId: id,
    type: timeOffType,
    start: isoDate,
    end: isoDate,
    partial: z.boolean().optional(),
  }).refine(timeOffRangeInOrder, { message: TIME_OFF_RANGE_MESSAGE, path: ["end"] }),
  TIMEOFF_APPROVED: z.object({ timeOffId: id }),
  TIMEOFF_DENIED: z.object({ timeOffId: id }),
  AVAILABILITY_SET: z.object({
    employeeId: id,
    // Bounded (2026-12-15): an event is kept forever, and these lists were unbounded. Up to four windows a day (the
    // editor sends one; isAvailable takes any window that covers the shift), each starting before it ends (the editor
    // checked that; a direct request did not, and a window ending before it starts never matches a shift). A year of
    // days off.
    weekly: z
      .array(
        z
          .object({ dayOfWeek: z.number().int().min(0).max(6), from: hhmm, to: hhmm })
          .refine((w) => w.from < w.to, { message: "Each available day needs a start time before its end time.", path: ["to"] }),
      )
      .max(28)
      .optional(),
    unavailableDates: z.array(isoDate).max(366).optional(),
  }),
  COVERAGE_REQ_DEFINED: z.object({
    requirementId: id,
    appliesTo: z.enum(["day", "shift", "role"]),
    timeWindow: z.object({ start: hhmm, end: hhmm }).optional(),
    minHeadcount: headcount,
    minByRole: roleCounts.optional(),
  }),
  COVERAGE_REQ_CHANGED: z.object({
    requirementId: id,
    appliesTo: z.enum(["day", "shift", "role"]).optional(),
    timeWindow: z.object({ start: hhmm, end: hhmm }).optional(),
    minHeadcount: headcount.optional(),
    minByRole: roleCounts.optional(),
  }),
  // Tombstone: remove a coverage requirement (the projector deletes it). Corrections stay append-only.
  COVERAGE_REQ_REMOVED: z.object({ requirementId: id }),
  SWAP_REQUESTED: z.object({ shiftId: id, fromEmployeeId: id, toEmployeeId: id }),
  SWAP_APPROVED: z.object({ shiftId: id, fromEmployeeId: id, toEmployeeId: id }),
};

export const scheduleEventTypeSchema = z.enum(
  SCHEDULE_EVENT_TYPES as [ScheduleEventType, ...ScheduleEventType[]],
);

export type ValidatedEvent = { type: ScheduleEventType; payload: Record<string, unknown> };

/**
 * Validate a (type, payload) against the type's schema. Returns the validated event or a list of
 * issues. Never throws — the caller turns issues into a 400.
 */
export function validateScheduleEvent(
  type: unknown,
  payload: unknown,
): { ok: true; event: ValidatedEvent } | { ok: false; issues: string[] } {
  const t = scheduleEventTypeSchema.safeParse(type);
  if (!t.success) {
    return { ok: false, issues: [`unknown event type: ${String(type)}`] };
  }
  const schema = PAYLOADS[t.data];
  const parsed = schema.safeParse(payload ?? {});
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  }
  return { ok: true, event: { type: t.data, payload: parsed.data as Record<string, unknown> } };
}
