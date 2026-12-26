import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Course quizzes (0473; Gong C-ENAB-22). Pinned:
 *   · POST ./quiz — only the rep's own assignment; only a quiz in the CURRENT version; graded against THAT version's
 *     key; every try kept; a pass writes the step's completion (an earlier pass's duplicate is fine), a miss doesn't;
 *     a quiz with no key is a 409, never graded against nothing; the answer never names the right choice.
 *   · GET — a rep's read carries the questions and their tries, never the key; the team read carries each quiz's result.
 *   · PUT — a quiz can't be ticked done by hand.
 */
const st = vi.hoisted(() => ({
  who: { userId: "rep1", companyId: "co1" },
  manager: false,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  inserts: [] as Array<[string, Record<string, unknown>]>,
  insertErr: {} as Record<string, { code?: string; message: string }>,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.who) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? st.who : null))));
vi.mock("@/lib/api/treeAccess", () => ({
  treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids),
  treeAllowsRepChecked: vi.fn(async () => true),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.order = () => q;
      q.limit = () => q;
      q.eq = (k: string, v: unknown) => (filters.push((r) => r[k] === v), q);
      q.in = (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q);
      const rows = () => (st.tables[t] ?? []).filter((r) => filters.every((f) => f(r)));
      q.range = async (from: number) => ({ data: from > 0 ? [] : rows(), error: null });
      q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: rows(), error: null }));
      q.insert = async (v: Record<string, unknown>) => {
        st.inserts.push([t, v]);
        return { error: st.insertErr[t] ?? null };
      };
      return q;
    },
  }),
}));

import { POST as QUIZ } from "../quiz/route";
import { GET, PUT } from "../route";
const QZ = { pass: 80, questions: [{ q: "First?", choices: ["Pitch", "Discovery"] }, { q: "Open questions?", choices: ["Yes", "No", "Sometimes"] }] };
const step = (v: number, p: number, uid: string, kind = "lesson", quiz: unknown = null) => ({ company_id: "co1", course_id: "k1", version: v, position: p, step_uid: uid, title: uid, body: kind === "lesson" ? "b" : "", kind, quiz, id: v * 10 + p });
const take = (body: unknown) => QUIZ(new Request("http://t/x", { method: "POST", body: JSON.stringify(body) }) as never);
const of = (t: string) => st.inserts.filter(([x]) => x === t).map(([, v]) => v);

beforeEach(() => {
  st.who = { userId: "rep1", companyId: "co1" };
  st.manager = false;
  st.inserts = [];
  st.insertErr = {};
  st.tables = {
    training_course_assignments: [
      { id: "a1", company_id: "co1", course_id: "k1", rep_id: "rep1", assigned_by: "mgr1", due_at: "2999-01-01T00:00:00Z", created_at: "2026-11-26T00:00:00Z" },
      { id: "a2", company_id: "co1", course_id: "k1", rep_id: "rep2", assigned_by: "mgr1", due_at: "2999-01-01T00:00:00Z", created_at: "2026-11-26T00:00:00Z" },
    ],
    // Version 1's quiz had another key; version 2 is current.
    training_course_steps: [step(1, 1, "q1", "quiz", QZ), step(2, 1, "l1"), step(2, 2, "q1", "quiz", QZ)],
    training_quiz_keys: [
      { company_id: "co1", course_id: "k1", version: 1, step_uid: "q1", answers: [0, 0] },
      { company_id: "co1", course_id: "k1", version: 2, step_uid: "q1", answers: [1, 0] },
    ],
    training_courses: [{ id: "k1", company_id: "co1", title: "Discovery", summary: null, retired_at: null }],
    training_step_completions: [],
    training_quiz_attempts: [
      { id: 1, company_id: "co1", assignment_id: "a1", step_uid: "q1", correct: 1, total: 2, passed: false },
      { id: 2, company_id: "co1", assignment_id: "a2", step_uid: "q1", correct: 2, total: 2, passed: true },
    ],
    profiles: [{ id: "rep1", company_id: "co1", full_name: "Rae", status: "active" }, { id: "rep2", company_id: "co1", full_name: "Ray", status: "active" }, { id: "mgr1", company_id: "co1", full_name: "Max", status: "active" }],
  };
});

describe("POST quiz", () => {
  it("a pass by the current version's key keeps the try and writes the completion; the answer names no right choice", async () => {
    const r = await take({ assignmentId: "a1", stepUid: "q1", answers: [1, 0] });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toEqual({ correct: 2, total: 2, passed: true, right: [true, true], pass: 80 });
    expect(of("training_quiz_attempts")).toEqual([{ company_id: "co1", assignment_id: "a1", step_uid: "q1", version: 2, rep_id: "rep1", answers: [1, 0], total: 2, correct: 2, passed: true }]);
    expect(of("training_step_completions")).toEqual([{ company_id: "co1", assignment_id: "a1", step_uid: "q1", rep_id: "rep1" }]);
  });
  it("a miss keeps the try, writes no completion, and gives the score only — never which questions were right", async () => {
    const body = await (await take({ assignmentId: "a1", stepUid: "q1", answers: [0, 0] })).json();
    expect(body).toEqual({ correct: 1, total: 2, passed: false, pass: expect.any(Number) });
    expect(of("training_quiz_attempts")).toHaveLength(1);
    expect(of("training_step_completions")).toEqual([]);
  });
  it("a pass after an earlier pass (completion already there) is fine; another write failure is said", async () => {
    st.insertErr.training_step_completions = { code: "23505", message: "dupe" };
    expect((await take({ assignmentId: "a1", stepUid: "q1", answers: [1, 0] })).status).toBe(200);
    st.insertErr.training_step_completions = { message: "down" };
    const r = await take({ assignmentId: "a1", stepUid: "q1", answers: [1, 0] });
    expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/passed, but it didn't save/);
  });
  it("someone else's assignment is 404; a lesson is 400; a step gone from the course is 409", async () => {
    expect((await take({ assignmentId: "a2", stepUid: "q1", answers: [1, 0] })).status).toBe(404);
    expect((await take({ assignmentId: "a1", stepUid: "l1", answers: [0] })).status).toBe(400);
    const gone = await take({ assignmentId: "a1", stepUid: "gone", answers: [0] });
    expect(gone.status).toBe(409);
    expect((await gone.json()).error).toBe("That quiz isn't in this course any more. Check the course's current lessons.");
    expect(st.inserts).toEqual([]);
  });
  it("unanswered or out-of-range answers are not graded; no key is a 409; nothing written", async () => {
    expect((await take({ assignmentId: "a1", stepUid: "q1", answers: [1] })).status).toBe(400);
    expect((await take({ assignmentId: "a1", stepUid: "q1", answers: [1, 3] })).status).toBe(400);
    expect((await take({ assignmentId: "a1", stepUid: "q1", answers: [1, null] })).status).toBe(400);
    st.tables.training_quiz_keys = st.tables.training_quiz_keys!.filter((k) => k.version !== 2);
    const r = await take({ assignmentId: "a1", stepUid: "q1", answers: [1, 0] });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/ask your manager/);
    expect(st.inserts).toEqual([]);
  });
});

describe("GET and PUT with a quiz", () => {
  it("a rep's read has the questions and their tries, never the key", async () => {
    const body = await (await GET(new Request("http://t/x") as never)).json();
    const q = body.assignments[0].steps.find((s: { uid: string }) => s.uid === "q1");
    expect(q).toMatchObject({ kind: "quiz", quiz: QZ, done: false, quizResult: { tries: 1, best: 50, passed: false } });
    expect(q.answers).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("answers");
  });
  it("the team read carries each quiz's result per rep", async () => {
    st.who = { userId: "mgr1", companyId: "co1" };
    st.manager = true;
    const body = await (await GET(new Request("http://t/x?team=1") as never)).json();
    const byRep = Object.fromEntries(body.assignments.map((a: { repId: string; quizzes: unknown }) => [a.repId, a.quizzes]));
    expect(byRep.rep1).toEqual([{ uid: "q1", title: "q1", tries: 1, best: 50, passed: false }]);
    expect(byRep.rep2).toEqual([{ uid: "q1", title: "q1", tries: 1, best: 100, passed: true }]);
  });
  it("a quiz can't be ticked done by hand", async () => {
    const r = await PUT(new Request("http://t/x", { method: "PUT", body: JSON.stringify({ assignmentId: "a1", stepUid: "q1" }) }) as never);
    expect(r.status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
});
