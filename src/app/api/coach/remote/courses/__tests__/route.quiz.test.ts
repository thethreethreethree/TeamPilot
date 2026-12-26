import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/courses with quizzes (0473; Gong C-ENAB-22). Pinned: a quiz step is saved with its questions and
 * its key goes to training_quiz_keys (same course, version and step), after the steps; a new course whose key fails is
 * retired; a new version whose key fails says so (502); a bad quiz is refused before anything is written; the
 * manager's read brings each current quiz's key back, and flags a quiz that has none.
 */
const st = vi.hoisted(() => ({
  top: [] as Array<{ version: number }>,
  keyError: null as { message: string } | null,
  inserts: [] as Array<[string, unknown]>,
  updates: [] as Array<[string, unknown]>,
  data: {} as Record<string, unknown[]>,
}));
vi.mock("@/lib/coach/remote/lessonListenServer", () => ({ itemListenNeed: vi.fn(async () => new Map()) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => ({ userId: "mgr1", companyId: "co1" }))));
vi.mock("@/lib/coach/remote/coursePractice", () => ({ assignPractice: vi.fn(async () => "ok"), retiredScenarios: vi.fn(async () => new Set()), scenariosUsable: vi.fn(async () => true) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order", "is"]) q[m] = () => q;
      q.limit = async () => ({ data: t === "training_quiz_keys" ? (st.data[t] ?? []) : st.top, error: null });
      q.maybeSingle = async () => ({ data: t === "training_courses" ? { id: "k1", retired_at: null } : null, error: null });
      q.insert = (v: unknown) => {
        st.inserts.push([t, v]);
        if (t === "training_courses") return { select: () => ({ single: async () => ({ data: { id: "k-new" }, error: null }) }) };
        return Promise.resolve({ error: t === "training_quiz_keys" ? st.keyError : null });
      };
      q.update = (v: unknown) => {
        st.updates.push([t, v]);
        return q;
      };
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: st.data[t] ?? [{ id: "k1" }], error: null }));
      q.range = async (from: number) => ({ data: from > 0 ? [] : (st.data[t] ?? []), error: null });
      return q;
    },
  }),
}));

import { GET, POST, PUT } from "../route";
const call = (fn: typeof POST, body: unknown) => fn(new Request("http://t/x", { method: "POST", body: JSON.stringify(body) }) as never);
const QUIZ = { pass: 75, questions: [{ q: " First? ", choices: ["Pitch", " Discovery "] }] };
const quizStep = { kind: "quiz", title: "Check", body: "", quiz: QUIZ, answers: [1], linkUrl: "https://x.example" };

beforeEach(() => {
  st.top = [];
  st.keyError = null;
  st.inserts = [];
  st.updates = [];
  st.data = {};
});

describe("courses with a quiz", () => {
  it("a new course saves the quiz trimmed, with no link, then its key for the same step", async () => {
    const r = await call(POST, { title: "Discovery", steps: [{ title: "Read", body: "Text" }, quizStep] });
    expect(r.status).toBe(200);
    const steps = st.inserts.find(([t]) => t === "training_course_steps")![1] as Array<Record<string, unknown>>;
    expect(steps[0]).toMatchObject({ kind: "lesson", quiz: null });
    expect(steps[1]).toMatchObject({ kind: "quiz", quiz: { pass: 75, questions: [{ q: "First?", choices: ["Pitch", "Discovery"] }] }, link_url: null, version: 1 });
    expect(JSON.stringify(steps)).not.toContain('"answers"');
    const keys = st.inserts.find(([t]) => t === "training_quiz_keys")![1] as Array<Record<string, unknown>>;
    expect(keys).toEqual([{ company_id: "co1", course_id: "k-new", version: 1, step_uid: steps[1]!.step_uid, answers: [1], created_by: "mgr1" }]);
    expect(st.inserts.map(([t]) => t)).toEqual(["training_courses", "training_course_steps", "training_quiz_keys"]);
  });
  it("a course with no quiz writes no key", async () => {
    await call(POST, { title: "Discovery", steps: [{ title: "Read", body: "Text" }] });
    expect(st.inserts.map(([t]) => t)).toEqual(["training_courses", "training_course_steps"]);
  });
  it("a new course whose key fails is retired", async () => {
    st.keyError = { message: "down" };
    expect((await call(POST, { title: "Discovery", steps: [quizStep] })).status).toBe(500);
    expect(st.updates).toEqual([["training_courses", { retired_at: expect.any(String) }]]);
  });
  it("a new version whose key fails says so", async () => {
    st.top = [{ version: 3 }];
    st.keyError = { message: "down" };
    const r = await call(PUT, { courseId: "k1", steps: [quizStep] });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/quiz's answers didn't/);
    expect((st.inserts.find(([t]) => t === "training_quiz_keys")![1] as Array<{ version: number }>)[0]!.version).toBe(4);
  });
  it.each([
    [{ ...quizStep, answers: [] }, /mark the right choice/],
    [{ ...quizStep, answers: [2] }, /mark the right choice/],
    [{ ...quizStep, quiz: { ...QUIZ, pass: 30 } }, /pass mark/],
    [{ ...quizStep, quiz: { pass: 80, questions: [] } }, /at least one question/],
    [{ ...quizStep, quiz: { pass: 80, questions: [{ q: "Q", choices: ["A", "a"] }] }, answers: [0] }, /twice/],
    [{ ...quizStep, quiz: { pass: 80, questions: [{ q: "Q", choices: ["A"] }] }, answers: [0] }, /2 to 6 choices/],
  ] as Array<[unknown, RegExp]>)("a bad quiz is refused before anything is written (%#)", async (bad, why) => {
    const r = await call(POST, { title: "Discovery", steps: [bad] });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(why);
    expect(st.inserts).toEqual([]);
  });
  it("the manager's read brings each current quiz's key back and flags one without", async () => {
    st.data = {
      training_courses: [{ id: "k1", title: "Discovery", summary: null, retired_at: null, created_at: "2026-12-01", created_by: "mgr1" }],
      training_course_steps: [
        { course_id: "k1", version: 2, position: 1, step_uid: "q1", title: "Check", body: "", kind: "quiz", quiz: QUIZ, id: 1 },
        { course_id: "k1", version: 2, position: 2, step_uid: "q2", title: "Again", body: "", kind: "quiz", quiz: QUIZ, id: 2 },
      ],
      training_quiz_keys: [{ course_id: "k1", version: 2, step_uid: "q1", answers: [1] }, { course_id: "k1", version: 1, step_uid: "q2", answers: [0] }],
    };
    const body = await (await GET(new Request("http://t/x") as never)).json();
    const [a, b] = body.courses[0].steps;
    expect(a).toMatchObject({ uid: "q1", kind: "quiz", quiz: QUIZ, answers: [1], keyMissing: false });
    expect(b).toMatchObject({ uid: "q2", answers: null, keyMissing: true });
  });
});
