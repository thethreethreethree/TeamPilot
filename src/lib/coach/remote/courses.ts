/**
 * Training courses — ordered lessons a manager writes and assigns (2026-11-26, Gong ledger F17.1; migration 0355).
 *
 * A course's lessons are stored as VERSIONS (§3.1): saving writes a whole new set of rows, and the current course is
 * the highest version. A step keeps its step_uid across versions, so a rep's "done" survives a reorder or a
 * rewording; a lesson removed from the current version simply stops counting. Progress is DERIVED here — one function
 * for the rep's list and the manager's table (§2.2). Pure, so it is tested.
 */
export const MAX_STEPS = 50;
export const TITLE_MAX = 120;
export const BODY_MAX = 4000;
export const SUMMARY_MAX = 600;

export type StepRow = { version: number; position: number; step_uid: string; title: string; body: string; kind?: string | null; scenario_id?: string | null; library_item_id?: string | null; link_url?: string | null; must_watch?: boolean | null; quiz?: unknown };

/**
 * 0473 (C-ENAB-22): a quiz — multiple-choice questions and a pass mark. The questions are on the step (every rep can
 * read them); which choice is right is NOT: the answers live apart (training_quiz_keys, managers only) and are graded
 * by the server. rss_valid_quiz checks the same shape.
 */
export const QUIZ_MAX_QUESTIONS = 20;
export const QUIZ_Q_MAX = 300;
export const QUIZ_CHOICE_MAX = 200;
export const QUIZ_MIN_CHOICES = 2;
export const QUIZ_MAX_CHOICES = 6;
export const QUIZ_DEFAULT_PASS = 80;
export type Quiz = { pass: number; questions: Array<{ q: string; choices: string[] }> };

/** A lesson (text the rep marks done), a practice (a scenario; done when its practice counts as done — 0357), or a
 *  quiz (0473; done when the rep passes it). */
export type Step = {
  uid: string; title: string; body: string; kind: "lesson" | "practice" | "quiz"; scenarioId: string | null;
  /** 0473: a quiz's questions (no answers). */
  quiz?: Quiz | null;
  /** 0473: a quiz's right choices, by place — only ever sent to a manager, never to a rep. */
  answers?: number[];
  /** A lesson may point at a call or clip in the company library, and/or an outside https page (0359). */
  libraryItemId?: string | null; linkUrl?: string | null;
  /** 0428: listen to the library item in full, at normal speed, inside the course, before the lesson can be done. */
  mustWatch?: boolean;
};
export const LINK_MAX = 500;
/** An outside link a lesson may carry: https only, no spaces, at most LINK_MAX. Null when absent; false when bad. */
export function cleanLink(v: unknown): string | null | false {
  if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return null;
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (t.length > LINK_MAX || /\s/.test(t)) return false;
  try {
    const u = new URL(t);
    return u.protocol === "https:" && u.hostname ? u.toString() : false;
  } catch {
    return false;
  }
}

/** The current version's lessons, in order. */
export function currentSteps(rows: StepRow[]): Step[] {
  if (!rows.length) return [];
  const v = Math.max(...rows.map((r) => Number(r.version)));
  return rows
    .filter((r) => Number(r.version) === v)
    .sort((a, b) => a.position - b.position)
    .map((r) => ({ uid: String(r.step_uid), title: r.title, body: r.body, kind: r.kind === "practice" ? "practice" : r.kind === "quiz" ? "quiz" : "lesson", ...(r.kind === "quiz" ? { quiz: (r.quiz as Quiz | null) ?? null } : {}), scenarioId: r.scenario_id ? String(r.scenario_id) : null, libraryItemId: r.library_item_id ? String(r.library_item_id) : null, linkUrl: r.link_url ?? null, mustWatch: r.must_watch === true && !!r.library_item_id }));
}

export function currentVersion(rows: Array<{ version: number }>): number {
  return rows.length ? Math.max(...rows.map((r) => Number(r.version))) : 0;
}

export type CourseState = "not_started" | "in_progress" | "done" | "overdue";
/** Done = every CURRENT lesson marked done; overdue = past due and not done. Completions of removed lessons don't count. */
export function courseProgress(args: { steps: Step[]; doneUids: Iterable<string>; dueAt: string; now?: Date }): { done: number; total: number; state: CourseState } {
  const done = new Set(args.doneUids);
  const total = args.steps.length;
  const n = args.steps.filter((s) => done.has(s.uid)).length;
  if (total > 0 && n === total) return { done: n, total, state: "done" };
  const now = (args.now ?? new Date()).getTime();
  if (Date.parse(args.dueAt) < now) return { done: n, total, state: "overdue" };
  return { done: n, total, state: n === 0 ? "not_started" : "in_progress" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The lessons a manager sent, checked: 1–MAX_STEPS, each with a title and text in bounds. A lesson that already exists
 * sends its uid back and keeps it; a new one gets a fresh uid (`newUid`). Returns an error sentence or the steps.
 */
export function parseSteps(raw: unknown, newUid: () => string): { ok: true; steps: Step[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "Add at least one lesson." };
  if (raw.length > MAX_STEPS) return { ok: false, error: `A course has at most ${MAX_STEPS} lessons.` };
  const steps: Step[] = [];
  const seen = new Set<string>();
  for (const [i, r] of raw.entries()) {
    const o = (r ?? {}) as { uid?: unknown; title?: unknown; body?: unknown; kind?: unknown; scenarioId?: unknown; libraryItemId?: unknown; linkUrl?: unknown; mustWatch?: unknown; quiz?: unknown; answers?: unknown };
    const kind = o.kind === "practice" ? "practice" : o.kind === "quiz" ? "quiz" : "lesson";
    const title = typeof o.title === "string" ? o.title.trim() : "";
    const body = typeof o.body === "string" ? o.body.trim() : "";
    const scenarioId = kind === "practice" && typeof o.scenarioId === "string" && UUID.test(o.scenarioId) ? o.scenarioId.toLowerCase() : null;
    if (!title || title.length > TITLE_MAX) return { ok: false, error: `Step ${i + 1} needs a title of up to ${TITLE_MAX} characters.` };
    if (kind === "lesson" && (!body || body.length > BODY_MAX)) return { ok: false, error: `Lesson ${i + 1} needs text of up to ${BODY_MAX} characters.` };
    if (kind === "practice" && !scenarioId) return { ok: false, error: `Step ${i + 1} needs a practice scenario.` };
    if (body.length > BODY_MAX) return { ok: false, error: `Step ${i + 1}'s note is over ${BODY_MAX} characters.` };
    const linkUrl = kind === "lesson" ? cleanLink(o.linkUrl) : null;
    if (linkUrl === false) return { ok: false, error: `Lesson ${i + 1}'s link must be a full https:// address.` };
    const libraryItemId = kind === "lesson" && typeof o.libraryItemId === "string" && UUID.test(o.libraryItemId) ? o.libraryItemId.toLowerCase() : null;
    // Must-listen needs a library item to listen to (0428's shape check); a flag without one is dropped, not an error.
    const mustWatch = kind === "lesson" && !!libraryItemId && o.mustWatch === true;
    let quiz: Quiz | null = null;
    let answers: number[] | undefined;
    if (kind === "quiz") {
      const q = parseQuiz(o.quiz, o.answers, i + 1);
      if (!q.ok) return q;
      quiz = q.quiz;
      answers = q.answers;
    }
    let uid = typeof o.uid === "string" && UUID.test(o.uid) ? o.uid.toLowerCase() : newUid();
    if (seen.has(uid)) uid = newUid(); // a duplicated lesson is a new lesson, not the same one twice
    seen.add(uid);
    steps.push(kind === "quiz" ? { uid, title, body, kind, scenarioId: null, libraryItemId: null, linkUrl: null, mustWatch: false, quiz, answers } : { uid, title, body, kind, scenarioId, libraryItemId, linkUrl, mustWatch });
  }
  return { ok: true, steps };
}

/**
 * 0473: a quiz as a manager sent it — its questions with their choices, a pass mark, and the right choice of each
 * (`answers`, by place). Trimmed; checked as rss_valid_quiz checks it, plus one answer per question within its choices.
 */
export function parseQuiz(raw: unknown, rawAnswers: unknown, n: number): { ok: true; quiz: Quiz; answers: number[] } | { ok: false; error: string } {
  const o = (raw ?? {}) as { pass?: unknown; questions?: unknown };
  const pass = o.pass === undefined ? QUIZ_DEFAULT_PASS : o.pass;
  if (typeof pass !== "number" || !Number.isInteger(pass) || pass < 50 || pass > 100) return { ok: false, error: `Quiz ${n}'s pass mark must be a whole percent from 50 to 100.` };
  if (!Array.isArray(o.questions) || o.questions.length === 0) return { ok: false, error: `Quiz ${n} needs at least one question.` };
  if (o.questions.length > QUIZ_MAX_QUESTIONS) return { ok: false, error: `A quiz has at most ${QUIZ_MAX_QUESTIONS} questions.` };
  const ans = Array.isArray(rawAnswers) ? rawAnswers : [];
  const questions: Quiz["questions"] = [];
  const answers: number[] = [];
  for (const [k, item] of o.questions.entries()) {
    const it = (item ?? {}) as { q?: unknown; choices?: unknown };
    const q = typeof it.q === "string" ? it.q.trim() : "";
    if (!q || q.length > QUIZ_Q_MAX) return { ok: false, error: `Quiz ${n}, question ${k + 1} needs text of up to ${QUIZ_Q_MAX} characters.` };
    const choices = Array.isArray(it.choices) ? it.choices.map((c) => (typeof c === "string" ? c.trim() : "")) : [];
    if (choices.length < QUIZ_MIN_CHOICES || choices.length > QUIZ_MAX_CHOICES) return { ok: false, error: `Quiz ${n}, question ${k + 1} needs ${QUIZ_MIN_CHOICES} to ${QUIZ_MAX_CHOICES} choices.` };
    if (choices.some((c) => !c || c.length > QUIZ_CHOICE_MAX)) return { ok: false, error: `Quiz ${n}, question ${k + 1}: each choice needs text of up to ${QUIZ_CHOICE_MAX} characters.` };
    if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) return { ok: false, error: `Quiz ${n}, question ${k + 1} lists a choice twice.` };
    const a = ans[k];
    if (typeof a !== "number" || !Number.isInteger(a) || a < 0 || a >= choices.length) return { ok: false, error: `Quiz ${n}, question ${k + 1}: mark the right choice.` };
    questions.push({ q, choices });
    answers.push(a);
  }
  return { ok: true, quiz: { pass, questions }, answers };
}

/**
 * 0473: grade a rep's answers against the key — how many are right, whether that reaches the pass mark, and which
 * questions were right (never which choice was; the quiz route sends that only after a pass). Answers of the wrong
 * length are not graded (null). Pure.
 */
export function gradeQuiz(quiz: Quiz, key: number[], answers: unknown): { correct: number; total: number; passed: boolean; right: boolean[] } | null {
  const total = quiz.questions.length;
  if (key.length !== total || !Array.isArray(answers) || answers.length !== total) return null;
  if (!answers.every((a, i) => typeof a === "number" && Number.isInteger(a) && a >= 0 && a < quiz.questions[i]!.choices.length)) return null;
  const right = answers.map((a, i) => a === key[i]);
  const correct = right.filter(Boolean).length;
  return { correct, total, passed: correct * 100 >= quiz.pass * total, right };
}

/** 0473: a rep's tries at one quiz, summed for display: how many, the best score, and whether any passed. Pure. */
export function quizSummary(tries: Array<{ correct: number; total: number; passed: boolean }>): { tries: number; best: number | null; passed: boolean } {
  if (!tries.length) return { tries: 0, best: null, passed: false };
  return { tries: tries.length, best: Math.max(...tries.map((t) => Math.round((t.correct * 100) / t.total))), passed: tries.some((t) => t.passed) };
}
