import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { currentSteps, type StepRow } from "@/lib/coach/remote/courses";
import { openListenItem } from "@/lib/coach/remote/lessonListenServer";
import { readJsonObject } from "@/lib/api/readJsonObject";

/** A missing silenced copy of a trimmed call is made after the answer (ffmpeg, traced in next.config.ts). */
export const maxDuration = 300;

/**
 * POST /api/coach/remote/course-assignments/listen { assignmentId, stepUid } — the rep starts a must-listen lesson
 * (RSS Phase 24, 2026-12-05; Gong F17.2; migration 0428). Checks: the assignment is the caller's own, the step is in the
 * course's CURRENT version and is must-listen, and its library item is playable to them by the library's own rules
 * (openListenItem). Then it appends a training_lesson_listens row (the start, with the length to hear) and returns the
 * signed audio and the clip's bounds. The lesson's "mark done" (PUT ..) checks those rows. Company-pinned (INV29).
 * The recording's audio is the only call data returned, and only after the library's checks; hidden calls are checked
 * in openListenItem (hiddenFrom, 0337).
 */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-course-listen", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let b: { assignmentId?: unknown; stepUid?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  if (typeof b.assignmentId !== "string" || typeof b.stepUid !== "string") return NextResponse.json({ error: "Which lesson?" }, { status: 400 });
  const admin = createAdminClient();
  const { data: a, error: aErr } = await admin.from("training_course_assignments").select("id, course_id").eq("company_id", ctx.companyId).eq("id", b.assignmentId).eq("rep_id", ctx.userId).maybeSingle();
  if (aErr) {
    console.error(`[course-listen] assignment read failed: ${aErr.message}`);
    return NextResponse.json({ error: "Couldn't open the lesson — try again." }, { status: 500 });
  }
  if (!a) return NextResponse.json({ error: "Course not found." }, { status: 404 });
  const { data: rows, error: sErr } = await fetchAllPagedResult<StepRow & { id: number }>(
    (from, to) => admin.from("training_course_steps").select("version, position, step_uid, title, body, kind, scenario_id, library_item_id, link_url, must_watch, id").eq("company_id", ctx.companyId).eq("course_id", a.course_id).order("id", { ascending: true }).range(from, to),
    { label: "course steps", maxRows: 50_000 },
  );
  if (sErr) {
    console.error(`[course-listen] steps read failed: ${sErr.message}`);
    return NextResponse.json({ error: "Couldn't open the lesson — try again." }, { status: 500 });
  }
  const step = currentSteps(rows ?? []).find((s) => s.uid === b.stepUid);
  if (!step) return NextResponse.json({ error: "That lesson isn't in this course any more. Check the course's current lessons." }, { status: 409 });
  if (!step.mustWatch || !step.libraryItemId) return NextResponse.json({ error: "This lesson isn't a must-listen lesson." }, { status: 400 });
  const item = await openListenItem({ req, admin, companyId: ctx.companyId, userId: ctx.userId, itemId: step.libraryItemId });
  if (!item.ok) return NextResponse.json({ error: item.error }, { status: item.status });
  const { data: row, error: iErr } = await admin
    .from("training_lesson_listens")
    .insert({ company_id: ctx.companyId, assignment_id: a.id, step_uid: step.uid, rep_id: ctx.userId, need_ms: item.needMs })
    .select("created_at")
    .maybeSingle();
  if (iErr || !row) {
    console.error(`[course-listen] start failed: ${iErr?.message ?? "no row"}`);
    return NextResponse.json({ error: "Couldn't start the lesson — try again." }, { status: 500 });
  }
  return NextResponse.json({ audioUrl: item.audioUrl, startMs: item.startMs, endMs: item.endMs, needMs: item.needMs, startedAt: row.created_at });
}
