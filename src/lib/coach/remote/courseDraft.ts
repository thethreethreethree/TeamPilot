/**
 * AI course builder (Gong gap C-ENAB-22, "AI-built courses"; founder standing go-ahead 2026-12-13). A manager pastes
 * their OWN training material; the AI drafts lessons and a quiz from it; the draft opens in the course editor and
 * nothing is saved until the manager saves it there (§3.3: the AI drafts, the manager decides).
 *
 * The source is the manager's text, never call transcripts: a saved course is training text that legal erasure
 * (§3.1.1) does not reach, so customer words must not get into it. Every lesson and question names the paragraphs of
 * the source it rests on; anything resting on none — or on a paragraph that isn't there — is dropped, never shown as
 * if it came from the manager's material. Pure, so it is tested.
 */
import { BODY_MAX, TITLE_MAX, SUMMARY_MAX, parseQuiz, type Quiz } from "./courses";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";

export const SOURCE_MIN = 200;
export const SOURCE_MAX = 20_000;
export const TOPIC_MAX = 200;
export const DRAFT_MAX_LESSONS = 8;
export const DRAFT_MAX_QUESTIONS = 8;
const MAX_PARAS = 300;

/** The source split into numbered paragraphs (blank lines, else single lines when there are none), empty ones gone. */
export function sourceParagraphs(source: string): string[] {
  const text = source.replace(/\r\n?/g, "\n").trim();
  const blocks = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const paras = blocks.length > 1 ? blocks : text.split("\n").map((p) => p.trim()).filter(Boolean);
  return paras.slice(0, MAX_PARAS);
}

export const COURSE_DRAFT_SYSTEM = `You turn a sales manager's own training material into a short course for their reps. Use ONLY the numbered paragraphs given. Answer as JSON only.

Return exactly:
{"title": "<course title>", "summary": "<one or two sentences: what reps will learn>",
 "lessons": [{"title": "<lesson title>", "body": "<the lesson, in plain sentences>", "from": [<paragraph numbers>]}],
 "quiz": {"questions": [{"q": "<question>", "choices": ["<choice>", "<choice>", ...], "answer": <index of the right choice, from 0>, "from": [<paragraph numbers>]}]}}

- 2 to 8 lessons, in a sensible teaching order. Each lesson body is at most 1200 characters and says only what the
  paragraphs it lists say — reword and organize, never add facts, numbers, names, products or claims that aren't there.
- 3 to 8 quiz questions that check the lessons. 3 or 4 choices each, all different, exactly one right by the material.
  Wrong choices must be plausible but clearly wrong by the paragraphs listed.
- "from" lists the paragraph numbers ([1], [2], ...) each lesson or question rests on. Something no paragraph supports
  is left out, not guessed.
- Titles at most 80 characters. No preamble, no markdown.`;

/** The material as the model sees it: an optional focus, then the numbered paragraphs. */
export function draftPrompt(topic: string | null, paras: string[]): string {
  const focus = topic ? `Focus: ${topic}\n\n` : "";
  return `${focus}Material:\n${paras.map((p, i) => `[${i + 1}] ${p}`).join("\n\n")}`;
}

export type DraftStep =
  | { kind: "lesson"; title: string; body: string; from: number[] }
  | { kind: "quiz"; title: string; body: string; quiz: Quiz; answers: number[] };
export type CourseDraft = { title: string; summary: string; steps: DraftStep[]; dropped: number };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Paragraph numbers that exist, once each; none → null (the item rests on nothing and is dropped). */
function cites(v: unknown, n: number): number[] | null {
  if (!Array.isArray(v)) return null;
  const ok = [...new Set(v.filter((x): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= n))];
  return ok.length ? ok.sort((a, b) => a - b) : null;
}

/**
 * The model's answer, checked: lessons with a title, text in bounds and paragraphs that exist; quiz questions that
 * pass the quiz rules (parseQuiz) and rest on paragraphs. `dropped` counts what was left out, so the manager is told.
 * Null when nothing usable came back (no lesson survived).
 */
export function parseCourseDraft(text: string, paraCount: number): CourseDraft | null {
  let j: unknown;
  try {
    j = parseJsonReply(text);
  } catch {
    return null;
  }
  const o = (j ?? {}) as { title?: unknown; summary?: unknown; lessons?: unknown; quiz?: unknown };
  let dropped = 0;
  const lessons: DraftStep[] = [];
  for (const l of Array.isArray(o.lessons) ? o.lessons : []) {
    const it = (l ?? {}) as { title?: unknown; body?: unknown; from?: unknown };
    const title = str(it.title, TITLE_MAX);
    const body = str(it.body, BODY_MAX);
    const from = cites(it.from, paraCount);
    if (!title || !body || !from || lessons.length >= DRAFT_MAX_LESSONS) {
      dropped++;
      continue;
    }
    lessons.push({ kind: "lesson", title, body, from });
  }
  if (!lessons.length) return null;
  const qs: Array<{ q: string; choices: string[] }> = [];
  const answers: number[] = [];
  const quiz = (o.quiz ?? {}) as { questions?: unknown };
  for (const q of Array.isArray(quiz.questions) ? quiz.questions : []) {
    const it = (q ?? {}) as { q?: unknown; choices?: unknown; answer?: unknown; from?: unknown };
    const one = parseQuiz({ pass: 80, questions: [{ q: it.q, choices: it.choices }] }, [it.answer], 1);
    if (!one.ok || !cites(it.from, paraCount) || qs.length >= DRAFT_MAX_QUESTIONS) {
      dropped++;
      continue;
    }
    qs.push(one.quiz.questions[0]!);
    answers.push(one.answers[0]!);
  }
  const steps: DraftStep[] = [...lessons];
  if (qs.length) steps.push({ kind: "quiz", title: "Check what you learned", body: "", quiz: { pass: 80, questions: qs }, answers });
  return { title: str(o.title, TITLE_MAX) || "New course", summary: str(o.summary, SUMMARY_MAX), steps, dropped };
}
