import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/course-assignments/quiz (0473, C-ENAB-22): only the rep it was given to; graded on the CURRENT
 * version's key; every try kept; a pass writes the completion (a repeat pass is fine); a failed try never says which
 * questions were right (with unlimited tries that gave the key away), and the key is never sent.
 */
const quiz = { pass: 50, questions: [{ q: "A?", choices: ["x", "y"] }, { q: "B?", choices: ["x", "y", "z"] }] };
const st = vi.hoisted(() => ({
  assignment: { id: "as1", course_id: "c1" } as null | { id: string; course_id: string },
  steps: [] as unknown[],
  key: { answers: [1, 2] } as null | { answers: number[] },
  attemptErr: null as null | { message: string },
  completionErr: null as null | { code: string; message: string },
  eqs: {} as Record<string, Array<[string, unknown]>>,
  inserts: {} as Record<string, unknown[]>,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => ((st.eqs[t] ??= []).push([c, v]), q),
        order: () => q,
        range: async () => ({ data: st.steps, error: null }),
        maybeSingle: async () => ({ data: t === "training_course_assignments" ? st.assignment : st.key, error: null }),
        insert: async (row: unknown) => {
          (st.inserts[t] ??= []).push(row);
          return { error: t === "training_quiz_attempts" ? st.attemptErr : st.completionErr };
        },
      };
      return q;
    },
  }),
}));
import { NextRequest } from "next/server";
import { POST } from "../route";
const send = (body: unknown) => POST(new NextRequest("http://x/api/coach/remote/course-assignments/quiz", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));
const step = (version: number, over: Record<string, unknown> = {}) => ({ id: version, version, position: 0, step_uid: "q1", title: "Check", body: "", kind: "quiz", quiz, ...over });

beforeEach(() => {
  Object.assign(st, { assignment: { id: "as1", course_id: "c1" }, steps: [step(1, { quiz: { ...quiz, pass: 100 } }), step(2)], key: { answers: [1, 2] }, attemptErr: null, completionErr: null, eqs: {}, inserts: {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("answer a course quiz", () => {
  it("a pass keeps the try, writes the completion, and is graded on the current version", async () => {
    const r = await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 0] });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ correct: 1, total: 2, passed: true, pass: 50 });
    expect(st.eqs.training_quiz_keys).toContainEqual(["version", 2]);
    expect(st.inserts.training_quiz_attempts).toEqual([expect.objectContaining({ rep_id: "rep1", version: 2, correct: 1, passed: true })]);
    expect(st.inserts.training_step_completions).toEqual([{ company_id: "co1", assignment_id: "as1", step_uid: "q1", rep_id: "rep1" }]);
    expect(JSON.stringify(j)).not.toContain("answers");
  });
  it("a failed try is kept but says neither which questions were right nor the key", async () => {
    const j = await (await send({ assignmentId: "as1", stepUid: "q1", answers: [0, 0] })).json();
    expect(j).toEqual({ correct: 0, total: 2, passed: false, pass: 50 });
    expect(st.inserts.training_quiz_attempts).toHaveLength(1);
    expect(st.inserts.training_step_completions).toBeUndefined();
  });
  it("only the rep it was given to: the read is pinned to the caller and company, else not found", async () => {
    st.assignment = null;
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 2] })).status).toBe(404);
    expect(st.eqs.training_course_assignments).toEqual(expect.arrayContaining([["company_id", "co1"], ["rep_id", "rep1"], ["id", "as1"]]));
    expect(st.inserts).toEqual({});
  });
  it("a quiz with no saved key is said, never graded against nothing", async () => {
    st.key = null;
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 2] })).status).toBe(409);
    expect(st.inserts).toEqual({});
  });
  it("a step no longer in the course is a 409; a non-quiz step is a 400", async () => {
    expect((await send({ assignmentId: "as1", stepUid: "gone", answers: [1, 2] })).status).toBe(409);
    st.steps = [step(2, { kind: "lesson", quiz: null })];
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 2] })).status).toBe(400);
  });
  it("answers of the wrong count or out of range are refused and not kept", async () => {
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: [1] })).status).toBe(400);
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 9] })).status).toBe(400);
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: "1,2" })).status).toBe(400);
    expect(st.inserts).toEqual({});
  });
  it("passing again is fine; a completion that didn't save is said, with the try kept", async () => {
    st.completionErr = { code: "23505", message: "dup" };
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 2] })).status).toBe(200);
    st.completionErr = { code: "XX000", message: "x" };
    const r = await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 2] });
    expect(r.status).toBe(500);
    expect((await r.json()).error).toContain("You passed");
  });
  it("a try that didn't save is a 500 and nothing is completed", async () => {
    st.attemptErr = { message: "x" };
    expect((await send({ assignmentId: "as1", stepUid: "q1", answers: [1, 2] })).status).toBe(500);
    expect(st.inserts.training_step_completions).toBeUndefined();
  });
});
