import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { currentSteps, currentVersion, gradeQuiz, type StepRow } from "@/lib/coach/remote/courses";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/remote/course-assignments/quiz { assignmentId, stepUid, answers: number[] } — the rep answers a quiz
 * (Gong C-ENAB-22; migration 0473). Checks: the assignment is the caller's own and the step is a quiz in the course's
 * CURRENT version. Grades against that version's key (training_quiz_keys — never sent to the rep), keeps the try
 * (training_quiz_attempts, every one), and on a pass writes the step's completion, so progress is courseProgress's as
 * for any step (§2.2). Answers: the score and pass or not — never which choice was, and which questions were right only
 * after a pass: with tries unlimited, per-question flags on a failed try gave the key away in a few tries (review 2026-12-13).
 * Company-pinned (INV29). Courses hold no call or customer data.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-course-quiz", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  let b: { assignmentId?: unknown; stepUid?: unknown; answers?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  if (typeof b.assignmentId !== "string" || typeof b.stepUid !== "string" || !Array.isArray(b.answers)) return NextResponse.json({ error: "Which quiz, and your answers?" }, { status: 400 });
  const admin = createAdminClient();
  const fail = (what: string, msg: string) => {
    console.error(`[course-quiz] ${what} failed: ${msg}`);
    return NextResponse.json({ error: "Couldn't check your answers — try again." }, { status: 500 });
  };
  // Only the rep it was given to answers — a manager can't take a rep's quiz for them.
  const { data: a, error: aErr } = await admin.from("training_course_assignments").select("id, course_id").eq("company_id", ctx.companyId).eq("id", b.assignmentId).eq("rep_id", ctx.userId).maybeSingle();
  if (aErr) return fail("assignment read", aErr.message);
  if (!a) return NextResponse.json({ error: "Course not found." }, { status: 404 });
  const { data: rows, error: sErr } = await fetchAllPagedResult<StepRow & { id: number }>(
    (from, to) => admin.from("training_course_steps").select("version, position, step_uid, title, body, kind, scenario_id, library_item_id, link_url, must_watch, quiz, id").eq("company_id", ctx.companyId).eq("course_id", a.course_id).order("id", { ascending: true }).range(from, to),
    { label: "course steps", maxRows: 50_000 },
  );
  if (sErr) return fail("steps read", sErr.message);
  const version = currentVersion(rows ?? []);
  const step = currentSteps(rows ?? []).find((s) => s.uid === b.stepUid);
  if (!step) return NextResponse.json({ error: "That quiz isn't in this course any more. Check the course's current lessons." }, { status: 409 });
  if (step.kind !== "quiz" || !step.quiz) return NextResponse.json({ error: "That step isn't a quiz." }, { status: 400 });
  const { data: key, error: kErr } = await admin.from("training_quiz_keys").select("answers").eq("company_id", ctx.companyId).eq("course_id", a.course_id).eq("version", version).eq("step_uid", step.uid).maybeSingle();
  if (kErr) return fail("key read", kErr.message);
  // A quiz whose answers didn't save (the manager was told) can't be graded: said, never graded against nothing.
  if (!key) return NextResponse.json({ error: "This quiz can't be checked yet — ask your manager to save the course again." }, { status: 409 });
  const g = gradeQuiz(step.quiz, key.answers as number[], b.answers);
  if (!g) return NextResponse.json({ error: "Answer every question." }, { status: 400 });
  const { error: tErr } = await admin.from("training_quiz_attempts").insert({ company_id: ctx.companyId, assignment_id: a.id, step_uid: step.uid, version, rep_id: ctx.userId, answers: b.answers, total: g.total, correct: g.correct, passed: g.passed });
  if (tErr) return fail("try insert", tErr.message);
  if (g.passed) {
    const { error: cErr } = await admin.from("training_step_completions").insert({ company_id: ctx.companyId, assignment_id: a.id, step_uid: step.uid, rep_id: ctx.userId });
    // Passed before: the completion is already there. Any other failure is said — the try is kept, the pass isn't lost.
    if (cErr && cErr.code !== "23505") {
      console.error(`[course-quiz] completion failed: ${cErr.message}`);
      return NextResponse.json({ ...g, pass: step.quiz.pass, error: "You passed, but it didn't save as done. Submit again to retry." }, { status: 500 });
    }
    return NextResponse.json({ ...g, pass: step.quiz.pass });
  }
  return NextResponse.json({ correct: g.correct, total: g.total, passed: false, pass: step.quiz.pass });
}
