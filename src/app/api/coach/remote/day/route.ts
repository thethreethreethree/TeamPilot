import { NextRequest, NextResponse } from "next/server";
import { currentTranscriptVersions, onCurrentVersion } from "@/lib/coach/remote/currentBriefs";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import { dayPlanCoach } from "@/lib/claude";
import { clampOffset, DAY_PLAN_SYSTEM, dayBounds, parseDayPlan, prevDay, summariseYesterday } from "@/lib/coach/remote/macroMode";
import { listProspects } from "@/lib/coach/remote/prospects";
import { suggestTodos } from "@/lib/coach/remote/revenue/suggestedTodos";
import { EngageReadError, listEngage } from "@/lib/coach/remote/engage/today";
import { meetingFocus, nextBookedCall, skillScores, YESTERDAY_SKILLS } from "@/lib/coach/remote/yesterdayMetrics";
import { IsoDaySchema } from "@/lib/datetime/isoDay";

export const maxDuration = 60;

/**
 * /api/coach/remote/day?day=YYYY-MM-DD — Macro Mode's daily brain dump (MACRO-MODE-SPEC, 0303).
 *   GET  → { plan: null | { dump, items, needleMovers, createdAt }, yesterday, today: { calls, todos, steps, suggestions } }
 *          `steps` (RSS Phase 20a; Gong F26.3 one to-do list): the rep's own Engage flow steps due by the end of their
 *          day, so Today is one list — calls, deal to-dos and flow steps. A failed read is `stepsFailed`, never "none".
 *   POST { day, dump } → organize what the rep wrote into a plan (their items only; two needle movers) and keep it.
 * The day is the REP's calendar day, sent by their browser — the server's UTC date would start "today" at the wrong
 * hour for most reps. Yesterday's numbers are counted from the record, never written by a model. The plan is the
 * rep's own (0303: no manager read).
 */
const Day = IsoDaySchema;
const Body = z.object({ day: Day, dump: z.string().trim().min(1).max(4000), tzOffsetMin: z.number().int().min(-840).max(840).optional() });


export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-day-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const day = Day.safeParse(req.nextUrl.searchParams.get("day"));
  if (!day.success) return NextResponse.json({ error: "Which day?" }, { status: 400 });
  const offset = clampOffset(req.nextUrl.searchParams.get("tz"));
  const db = callerScopedDb(req) ?? (await createClient());

  const { data: planRow, error: pErr } = await db
    .from("remote_day_plans")
    .select("dump, plan, created_at")
    .eq("rep_id", ctx.userId)
    .eq("day", day.data)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (pErr && pErr.code !== "PGRST205" && pErr.code !== "42P01") {
    console.error(`[day] plan read failed user=${ctx.userId}: ${pErr.message}`);
    return NextResponse.json({ error: "Couldn't load your day." }, { status: 500 });
  }

  const [ys, ye] = dayBounds(prevDay(day.data), offset);
  const [calls, scores] = await Promise.all([
    // Sales calls only (2026-12-15): a recorded meeting is a video session too, and counted as one of yesterday's calls.
    db.from("coaching_sessions").select("id, outcome").eq("agent_id", ctx.userId).in("context", [...REMOTE_CONTEXTS]).not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`).gte("started_at", ys).lt("started_at", ye),
    db.from("pitch_scores_by_channel").select("id, total, rubric_version").eq("rep_id", ctx.userId).in("channel", [...REMOTE_CONTEXTS]).gte("recorded_at", ys).lt("recorded_at", ye),
  ]);
  if (calls.error || scores.error) {
    console.error(`[day] yesterday read failed user=${ctx.userId}: ${calls.error?.message ?? scores.error?.message}`);
    return NextResponse.json({ error: "Couldn't load yesterday's numbers." }, { status: 500 });
  }

  const prospects = await listProspects(db, ctx.userId);
  const todayCalls = (prospects ?? []).filter((p) => p.status === "open" && p.nextCallDate === day.data).map((p) => ({ id: p.id, name: p.name }));
  const todos = (prospects ?? [])
    .filter((p) => p.nextTodo && (p.nextTodo.due === null || p.nextTodo.due <= day.data))
    .map((p) => ({ prospectId: p.id, name: p.name, title: p.nextTodo!.title, due: p.nextTodo!.due, overdue: !!p.nextTodo!.due && p.nextTodo!.due < day.data }));

  // C-ENG-09: suggested to-dos that expire, read by rule from the same deals (no AI call). Null when the pipeline read
  // failed — the screen already says so; never "no suggestions".
  const suggestions = prospects ? suggestTodos(prospects, day.data, offset) : null;

  // Phase 20a: the rep's own flow steps due by the end of their day (listEngage replays each enrolment; read through
  // the rep's own client, so only their enrolments). Paused and ended enrolments have no due step.
  const [, dayEnd] = dayBounds(day.data, offset);
  let steps: Array<{ enrolmentId: string; prospectId: string; contactName: string | null; dealName: string | null; kind: string; subject: string; dueAt: string; overdue: boolean }> = [];
  let stepsFailed = false;
  try {
    // Business days are the company's (review 2026-12-20), as the Engage tab reads them: without the zone a step's due
    // time was worked out on UTC weekdays, so a step Engage showed due today could be missing here (or pushed past a
    // weekend). An unreadable zone falls back to UTC, the Engage route's own rule.
    const { data: co, error: coErr } = await db.from("companies").select("timezone").eq("id", ctx.companyId).maybeSingle();
    if (coErr) console.error(`[day] company timezone read failed company=${ctx.companyId}: ${coErr.message}`);
    const timeZone = (co as { timezone?: string | null } | null)?.timezone || "UTC";
    steps = (await listEngage(db, { repId: ctx.userId, timeZone }))
      .filter((i) => i.state === "active" && i.step && i.dueAt && i.dueAt < dayEnd)
      .sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))
      .map((i) => ({ enrolmentId: i.enrolmentId, prospectId: i.prospectId, contactName: i.contactName, dealName: i.dealName, kind: i.step!.kind, subject: i.step!.subject, dueAt: i.dueAt!, overdue: i.overdue }));
  } catch (e) {
    if (!(e instanceof EngageReadError)) throw e;
    console.error(`[day] flow steps read failed user=${ctx.userId}: ${e.message}`);
    stepsFailed = true;
  }

  // Founder edits 2026-11-30 (E6): Yesterday's Metrics — five skills out of 100 from yesterday's scored calls, read
  // from the rubric elements they were graded on, through the rep's own access.
  const pitchRows = (scores.data ?? []) as Array<{ id: string; rubric_version: string | null }>;
  let metrics: ReturnType<typeof skillScores> | null = { scored: 0, skills: skillScores([], []).skills };
  if (pitchRows.length) {
    const { data: els, error: eErr } = await db
      .from("pitch_score_elements")
      .select("pitch_id, element_id, grade, points")
      .in("pitch_id", pitchRows.slice(0, 150).map((p) => String(p.id)))
      .in("element_id", YESTERDAY_SKILLS.map((k) => k.elementId));
    if (eErr) {
      console.error(`[day] skill read failed user=${ctx.userId}: ${eErr.message}`);
      metrics = null; // said on the screen, never shown as zeros
    } else metrics = skillScores(pitchRows.slice(0, 150), (els ?? []) as Array<{ pitch_id: string; element_id: string; grade: string; points: number | null }>);
  }
  // ...and Next Meeting's Focus: the soonest booked call on an open deal, with the agenda the deal's last call brief
  // wrote for the next meeting (through the rep's own access; a hidden call's brief stays hidden).
  let nextMeeting: { prospectId: string; name: string | null; date: string; agenda: string[]; bringUp: string[] } | null | "failed" = null;
  const next = prospects ? nextBookedCall(prospects, day.data) : null;
  // A failed pipeline read is "couldn't read", never "no call booked" (pre-Zoom review 2026-12-01: a rep with a call
  // booked was told to book one).
  if (!prospects) nextMeeting = "failed";
  else if (next) {
    const { data: links, error: lErr } = await db.from("remote_prospect_calls").select("session_id").eq("prospect_id", next.id).order("id", { ascending: false }).limit(20);
    const ids = ((links ?? []) as Array<{ session_id: string }>).map((l) => String(l.session_id));
    // Briefs on each call's current transcript only (review 2026-12-14): a pre-trim brief cites removed lines.
    const { data: briefs, error: bErr } = ids.length
      ? await db.from("remote_call_briefs").select("session_id, transcript_version, next_meeting, created_at").in("session_id", ids).order("created_at", { ascending: false }).limit(200)
      : { data: [], error: null };
    const current = ids.length && !lErr && !bErr ? await currentTranscriptVersions(db, ids) : new Map<string, number>();
    if (lErr || bErr || !current) {
      console.error(`[day] next meeting read failed user=${ctx.userId}: ${(lErr ?? bErr)?.message ?? "transcript version read failed"}`);
      nextMeeting = "failed";
    } else {
      const live = onCurrentVersion((briefs ?? []) as Array<{ session_id: string; transcript_version: number | null; next_meeting: unknown }>, current);
      const f = meetingFocus(live[0]?.next_meeting);
      nextMeeting = { prospectId: next.id, name: next.name ?? null, date: next.nextCallDate!, ...f };
    }
  }

  const plan = planRow
    ? {
        dump: planRow.dump as string,
        items: ((planRow.plan as { items?: unknown })?.items ?? []) as Array<{ time: string | null; what: string }>,
        needleMovers: ((planRow.plan as { needle_movers?: unknown })?.needle_movers ?? []) as string[],
        createdAt: planRow.created_at as string,
      }
    : null;
  return NextResponse.json({
    available: !pErr,
    plan,
    yesterday: summariseYesterday((calls.data ?? []) as Array<{ outcome: string | null }>, (scores.data ?? []) as Array<{ total: number | null }>),
    today: { calls: todayCalls, todos, steps, stepsFailed, pipelineFailed: prospects === null, suggestions },
    yesterdayMetrics: metrics,
    nextMeeting,
  });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-day-write", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());

  const r = await dayPlanCoach({
    companyId: ctx.companyId,
    systemPrompt: DAY_PLAN_SYSTEM,
    userMessage: `Today is ${body.day}. What I wrote:\n"""\n${body.dump}\n"""`,
  });
  // If the model is off or fails, the rep's own words are still kept: the brain dump is theirs either way.
  const plan = r.suppressed ? null : parseDayPlan(r.text, body.dump);
  const { error } = await db.from("remote_day_plans").insert({
    company_id: ctx.companyId,
    rep_id: ctx.userId,
    day: body.day,
    dump: body.dump,
    plan: plan ? { items: plan.items, needle_movers: plan.needleMovers } : {},
  });
  if (error) {
    console.error(`[day] plan store failed user=${ctx.userId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't save your plan." }, { status: 500 });
  }
  return NextResponse.json({ plan: plan ?? { items: [], needleMovers: [] }, organized: !!plan });
}
