import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { calendarDaySchema, timeOffRangeInOrder, TIME_OFF_RANGE_MESSAGE } from "@/lib/schedule/eventSchema";
import { fetchAllPaged } from "@/lib/supabase/paginate";
import { deriveState } from "@/lib/schedule/deriveState";
import { EVENT_COLUMNS, rowToEvent, type EventRow } from "@/lib/schedule/eventRow";
import { EMPLOYEE_COLUMNS, type EmployeeRow } from "@/lib/schedule/employeeRow";
import { getScheduleSettings, todayInTz } from "@/lib/schedule/settings";

/**
 * Schedule Management System — record a time-off request + the manager's decision (Phase 5/6 review flow).
 *
 * A manager records a time-off request for a staff member and, in the same action, the decision — approve
 * or deny (or leave it pending). Everything is append-only events (TIMEOFF_REQUESTED, then APPROVED/DENIED);
 * a correction is a new event. Manager-only (the manager operates the tool; standalone staff have no
 * account yet). The impact was shown by /timeoff/evaluate first — this only records the outcome.
 */
export const maxDuration = 30;

const Body = z.object({
  employeeId: z.string().uuid(),
  type: z.enum(["vacation", "sick", "personal", "day_off"]),
  start: calendarDaySchema,
  end: calendarDaySchema,
  decision: z.enum(["request", "approve", "deny"]).default("request"),
  // The page names the request before sending it, so a press whose answer was lost (or a 207 cut off) can be sent
  // again, or decided through the events route, without filing a second request (sweep 2026-12-25).
  timeOffId: z.string().uuid().optional(),
});

/** The company's recorded time off (derived from the log), each with the staff member's name, most-recent
 *  start first — so a manager can see who is off / pending, not just evaluate a new request. */
export async function GET(_req: NextRequest) {
  const ctx = await getCurrentAuthContext();
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  // Manager-only, as events GET (F4): RLS (0230) lets only managers read these tables, so a non-manager would get an
  // empty answer that reads as "none" — a permission denial dressed as no data (review 2026-12-14).
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a manager can view time off." }, { status: 403 });
  const sb = await createClient();
  try {
    const [evRows, empRows] = await Promise.all([
      fetchAllPaged<EventRow>(
        (from, to) => sb.from("schedule_event").select(EVENT_COLUMNS).eq("company_id", ctx.companyId).order("seq", { ascending: true }).order("id", { ascending: true }).range(from, to),
        { label: "schedule_event" },
      ),
      fetchAllPaged<EmployeeRow>(
        (from, to) => sb.from("schedule_employee").select(EMPLOYEE_COLUMNS).eq("company_id", ctx.companyId).order("id").range(from, to),
        { label: "schedule_employee" },
      ),
    ]);
    const nameOf = new Map(empRows.map((r) => [r.id, r.name]));
    const today = todayInTz((await getScheduleSettings(sb, ctx.companyId)).timezone); // company tz (0224)
    // Current/upcoming only — a fully-PAST time-off is over, so it's just noise that accumulates.
    const timeOff = Object.values(deriveState(evRows.map(rowToEvent)).timeOff)
      .filter((t) => t.end >= today)
      .map((t) => ({ ...t, employeeName: nameOf.get(t.employeeId) ?? "(unknown)" }))
      .sort((a, b) => a.start.localeCompare(b.start)); // soonest first
    // The company's day the list was filtered by, so the page judges "already ended" by it, not by the browser's date
    // (cross-exam round 39, D5).
    return NextResponse.json({ timeOff, today });
  } catch (e) {
    console.error("[schedule/timeoff] list read failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load time off." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "schedule-timeoff", windowMs: 60_000, max: 60 });
  if (limited) return limited;

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (!timeOffRangeInOrder(body)) return NextResponse.json({ error: TIME_OFF_RANGE_MESSAGE }, { status: 400 });

  const ctx = await getCurrentAuthContext();
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a manager can record time off." }, { status: 403 });

  const sb = await createClient();
  const timeOffId = body.timeOffId ?? crypto.randomUUID();

  // A named request sent again: when it is already on record it is not filed a second time, and only the decision is
  // appended; the same name used for another person, type or dates is refused (sweep 2026-12-25). Two sends racing past
  // this read can both append the request, and the log then holds it twice; the schedule still shows one, because the
  // first request with an id wins (deriveState).
  let alreadyRecorded = false;
  if (body.timeOffId) {
    const { data: prior, error: priorErr } = await sb
      .from("schedule_event")
      .select("payload")
      .eq("company_id", ctx.companyId)
      .eq("type", "TIMEOFF_REQUESTED")
      .eq("payload->>timeOffId", body.timeOffId)
      .order("seq", { ascending: true })
      .limit(1);
    if (priorErr) {
      console.error("[schedule/timeoff] prior request read failed:", priorErr.message);
      return NextResponse.json({ error: "Couldn't record the request." }, { status: 500 });
    }
    const first = (prior?.[0]?.payload ?? null) as Record<string, unknown> | null;
    if (first) {
      const same = first.employeeId === body.employeeId && first.type === body.type && first.start === body.start && first.end === body.end;
      if (!same) {
        return NextResponse.json({ error: "That request was already recorded for another person or other dates, so nothing was recorded." }, { status: 409 });
      }
      alreadyRecorded = true;
      // Review round 44: the decision already on record decides a press sent again. The same decision is not recorded a
      // second time; a different one is refused with what is on record, so a "Deny again anyway" after an Approve that
      // went through never flips the time off silently.
      const { data: decided, error: decidedErr } = await sb
        .from("schedule_event")
        .select("type")
        .eq("company_id", ctx.companyId)
        .in("type", ["TIMEOFF_APPROVED", "TIMEOFF_DENIED"])
        .eq("payload->>timeOffId", body.timeOffId)
        .order("seq", { ascending: false })
        .limit(1);
      if (decidedErr) {
        console.error("[schedule/timeoff] prior decision read failed:", decidedErr.message);
        return NextResponse.json({ error: "Couldn't record the decision." }, { status: 500 });
      }
      const onRecord = decided?.[0]?.type === "TIMEOFF_APPROVED" ? "approved" : decided?.[0]?.type === "TIMEOFF_DENIED" ? "denied" : null;
      if (onRecord) {
        const asked = body.decision === "approve" ? "approved" : body.decision === "deny" ? "denied" : null;
        if (asked === null || asked === onRecord) return NextResponse.json({ timeOffId, status: onRecord, alreadyRecorded: true }, { status: 201 });
        return NextResponse.json(
          { error: `This time off was already ${onRecord}, so it was not ${asked}. Nothing new was recorded.`, decided: onRecord, timeOffId },
          { status: 409 },
        );
      }
    }
  }

  // 1. The request (always recorded first).
  if (!alreadyRecorded) {
    const { error: reqErr } = await sb.rpc("append_schedule_event", {
      p_type: "TIMEOFF_REQUESTED",
      p_payload: { timeOffId, employeeId: body.employeeId, type: body.type, start: body.start, end: body.end },
    });
    if (reqErr) {
      console.error("[schedule/timeoff] request append failed:", reqErr.message);
      return NextResponse.json({ error: "Couldn't record the request." }, { status: 500 });
    }
  }

  // 2. The decision, if made now.
  let status: "requested" | "approved" | "denied" = "requested";
  if (body.decision === "approve" || body.decision === "deny") {
    const decisionType = body.decision === "approve" ? "TIMEOFF_APPROVED" : "TIMEOFF_DENIED";
    const { error: decErr } = await sb.rpc("append_schedule_event", {
      p_type: decisionType,
      p_payload: { timeOffId },
    });
    if (decErr) {
      // The request stands; the decision can be re-applied. Honest: don't claim it was decided.
      console.error("[schedule/timeoff] decision append failed:", decErr.message);
      return NextResponse.json(
        { timeOffId, status: "requested", warning: "Recorded the request, but couldn't record the decision — try approving/denying again." },
        { status: 207 },
      );
    }
    status = body.decision === "approve" ? "approved" : "denied";
  }

  return NextResponse.json({ timeOffId, status }, { status: 201 });
}
