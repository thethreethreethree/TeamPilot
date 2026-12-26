import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * /api/coach/remote/course-assignments (F17.1, 2026-11-26): a rep sees their courses with progress from the CURRENT
 * lessons; only that rep marks a lesson done, and only one in the current version; a manager's team view asks the tree
 * and an unanswerable tree check is a 503.
 */
const st = vi.hoisted(() => ({
  who: { userId: "rep1", companyId: "co1" },
  manager: false,
  tree: ["rep1", "rep2"] as string[] | null,
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  inserts: [] as Array<[string, unknown]>,
  failOne: "",
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.who) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? st.who : null))));
vi.mock("@/lib/api/treeAccess", () => ({
  treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => (st.tree === null ? null : ids.filter((i) => st.tree!.includes(i)))),
  treeAllowsRepChecked: vi.fn(async (_r: unknown, id: string) => (st.tree === null ? null : st.tree.includes(id))),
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
      q.maybeSingle = async () => (st.failOne === t ? { data: null, error: { message: "boom" } } : { data: rows()[0] ?? null, error: null });
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(res({ data: rows(), error: null }));
      q.insert = async (v: unknown) => {
        st.inserts.push([t, v]);
        return { error: null };
      };
      return q;
    },
  }),
}));

import { GET, PATCH, POST, PUT } from "../route";
const S = (v: number, p: number, uid: string) => ({ company_id: "co1", course_id: "k1", version: v, position: p, step_uid: uid, title: uid, body: "b", id: v * 10 + p });
const put = (body: unknown) => PUT(new Request("http://t/x", { method: "PUT", body: JSON.stringify(body) }) as never);

beforeEach(() => {
  st.who = { userId: "rep1", companyId: "co1" };
  st.manager = false;
  st.tree = ["rep1", "rep2"];
  st.inserts = [];
  st.failOne = "";
  st.tables = {
    training_course_assignments: [
      { id: "a1", company_id: "co1", course_id: "k1", rep_id: "rep1", assigned_by: "mgr1", due_at: "2999-01-01T00:00:00Z", created_at: "2026-11-26T00:00:00Z" },
      { id: "a2", company_id: "co1", course_id: "k1", rep_id: "rep9", assigned_by: "mgr1", due_at: "2999-01-01T00:00:00Z", created_at: "2026-11-26T00:00:00Z" },
    ],
    training_course_steps: [S(1, 1, "old"), S(2, 1, "u1"), S(2, 2, "u2")],
    training_courses: [{ id: "k1", company_id: "co1", title: "Discovery", summary: null, retired_at: null }],
    training_step_completions: [{ id: 1, company_id: "co1", assignment_id: "a1", step_uid: "u1" }, { id: 2, company_id: "co1", assignment_id: "a1", step_uid: "old" }],
    profiles: [{ id: "rep1", company_id: "co1", full_name: "Rae", status: "active" }, { id: "mgr1", company_id: "co1", full_name: "Max", status: "active" }],
  };
});

describe("course assignments", () => {
  it("a rep sees their own course, its current lessons, and progress that ignores a removed lesson", async () => {
    const body = await (await GET(new Request("http://t/x") as never)).json();
    expect(body.assignments).toHaveLength(1);
    const a = body.assignments[0];
    expect(a).toMatchObject({ title: "Discovery", done: 1, total: 2, state: "in_progress", assignedByName: "Max" });
    expect(a.steps.map((s: { uid: string; done: boolean }) => [s.uid, s.done])).toEqual([["u1", true], ["u2", false]]);
  });
  it("a manager's team view keeps the tree's reps, without lesson text; a failed tree check is a 503", async () => {
    st.who = { userId: "mgr1", companyId: "co1" };
    st.manager = true;
    const body = await (await GET(new Request("http://t/x?team=1") as never)).json();
    expect(body.assignments.map((a: { repId: string }) => a.repId)).toEqual(["rep1"]);
    expect(body.assignments[0].steps).toBeUndefined();
    st.tree = null;
    expect((await GET(new Request("http://t/x?team=1") as never)).status).toBe(503);
  });
  it("only the rep marks a lesson done, and only a lesson in the current version", async () => {
    expect((await put({ assignmentId: "a1", stepUid: "u2" })).status).toBe(200);
    expect(st.inserts).toEqual([["training_step_completions", { company_id: "co1", assignment_id: "a1", step_uid: "u2", rep_id: "rep1" }]]);
    const old = await put({ assignmentId: "a1", stepUid: "old" });
    expect(old.status).toBe(409);
    expect((await old.json()).error).toBe("That lesson isn't in this course any more. Check the course's current lessons.");
    expect((await put({ assignmentId: "a2", stepUid: "u2" })).status).toBe(404); // someone else's course
    expect(st.inserts).toHaveLength(1);
  });
  it("0428: a must-listen lesson is refused until a start of it has been open long enough to hear it — the server's clock, not the browser", async () => {
    st.tables.training_course_steps = [S(2, 1, "u1"), { ...S(2, 2, "m1"), library_item_id: "li1", must_watch: true }];
    st.tables.training_lesson_listens = [];
    expect((await put({ assignmentId: "a1", stepUid: "m1" })).status).toBe(409); // never started
    const now = Date.now();
    st.tables.training_lesson_listens = [{ id: 1, company_id: "co1", assignment_id: "a1", step_uid: "m1", rep_id: "rep1", need_ms: 60_000, created_at: new Date(now - 10_000).toISOString() }];
    const early = await put({ assignmentId: "a1", stepUid: "m1" });
    expect(early.status).toBe(409); // started 10 s ago, 60 s to hear
    expect((await early.json()).error).toMatch(/whole recording/);
    // Another rep's start of the same lesson doesn't count for this one.
    st.tables.training_lesson_listens.push({ id: 2, company_id: "co1", assignment_id: "a1", step_uid: "m1", rep_id: "rep2", need_ms: 60_000, created_at: new Date(now - 120_000).toISOString() });
    expect((await put({ assignmentId: "a1", stepUid: "m1" })).status).toBe(409);
    expect(st.inserts).toHaveLength(0);
    st.tables.training_lesson_listens.push({ id: 3, company_id: "co1", assignment_id: "a1", step_uid: "m1", rep_id: "rep1", need_ms: 60_000, created_at: new Date(now - 61_000).toISOString() });
    expect((await put({ assignmentId: "a1", stepUid: "m1" })).status).toBe(200);
    expect(st.inserts).toEqual([["training_step_completions", { company_id: "co1", assignment_id: "a1", step_uid: "m1", rep_id: "rep1" }]]);
  });
  it("0428: a must-listen flag without a library item is ignored (an ordinary lesson the rep marks done)", async () => {
    st.tables.training_course_steps = [{ ...S(2, 1, "x1"), must_watch: true }];
    expect((await put({ assignmentId: "a1", stepUid: "x1" })).status).toBe(200);
    const body = await (await GET(new Request("http://t/x") as never)).json();
    expect(body.assignments[0].steps[0].mustWatch).toBe(false);
  });
  it("a practice step (0357) is done from the rep's own attempt, opens its practice, and can't be ticked by hand", async () => {
    st.tables.training_course_steps = [S(2, 1, "u1"), { ...S(2, 3, "p1"), kind: "practice", scenario_id: "sc1", body: "" }];
    st.tables.training_scenarios = [{ id: "sc1", company_id: "co1", pass_score: 70 }];
    st.tables.training_assignments = [{ id: "ta1", company_id: "co1", rep_id: "rep1", scenario_id: "sc1", due_at: "2999-01-01T00:00:00Z" }];
    st.tables.training_attempts = [{ id: 1, company_id: "co1", assignment_id: "ta1", score: 60, applied: true, passed: false, created_at: "2026-11-26T00:00:00Z" }];
    let a = (await (await GET(new Request("http://t/x") as never)).json()).assignments[0];
    expect(a.steps[1]).toMatchObject({ uid: "p1", kind: "practice", done: false, practiceAssignmentId: "ta1", practiceState: "not_passed_yet" });
    expect(a).toMatchObject({ done: 1, total: 2 });
    st.tables.training_attempts.push({ id: 2, company_id: "co1", assignment_id: "ta1", score: 80, applied: true, passed: true, created_at: "2026-11-26T01:00:00Z" });
    a = (await (await GET(new Request("http://t/x") as never)).json()).assignments[0];
    expect(a).toMatchObject({ done: 2, total: 2, state: "done" });
    expect((await put({ assignmentId: "a1", stepUid: "p1" })).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("a manager moves a course's due date as a new row (0358); the rep sees the latest; outside the tree is a 404", async () => {
    st.who = { userId: "mgr1", companyId: "co1" };
    st.manager = true;
    const patch = (body: unknown) => PATCH(new Request("http://t/x", { method: "PATCH", body: JSON.stringify(body) }) as never);
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    expect((await patch({ assignmentId: "a1", dueAt: `${soon}T23:59:00` })).status).toBe(200);
    expect(st.inserts[0]![0]).toBe("training_course_due_changes");
    expect((await patch({ assignmentId: "a2", dueAt: `${soon}T23:59:00` })).status).toBe(404); // rep9: not in the tree
    st.who = { userId: "rep1", companyId: "co1" };
    st.manager = false;
    st.tables.training_course_due_changes = [{ id: 1, company_id: "co1", assignment_id: "a1", due_at: "2026-01-01T00:00:00Z" }, { id: 2, company_id: "co1", assignment_id: "a1", due_at: "2026-02-01T00:00:00Z" }];
    const a = (await (await GET(new Request("http://t/x") as never)).json()).assignments[0];
    expect(a).toMatchObject({ dueAt: "2026-02-01T00:00:00Z", state: "overdue" });
  });
  it("review 2026-11-26: a practice retired before the rep got it is shown, not counted", async () => {
    st.tables.training_course_steps = [S(2, 1, "u1"), { ...S(2, 2, "p1"), kind: "practice", scenario_id: "sc1", body: "" }];
    st.tables.training_scenarios = [{ id: "sc1", company_id: "co1", pass_score: null, retired_at: "2026-11-20T00:00:00Z" }];
    st.tables.training_assignments = [];
    const a = (await (await GET(new Request("http://t/x") as never)).json()).assignments[0];
    expect(a).toMatchObject({ done: 1, total: 1, state: "done" }); // u1 done; the retired practice leaves the count
    expect(a.steps[1]).toMatchObject({ uid: "p1", retired: true });
  });
  it("review 2026-11-26: assigning again retries practice for reps who already had the course, due with their current date", async () => {
    st.who = { userId: "mgr1", companyId: "co1" };
    st.manager = true;
    st.tables.training_course_steps = [{ ...S(2, 1, "p1"), kind: "practice", scenario_id: "sc1", body: "" }];
    st.tables.training_scenarios = [{ id: "sc1", company_id: "co1", pass_score: null, retired_at: null }];
    st.tables.training_assignments = [];
    st.tables.training_course_due_changes = [{ id: 1, company_id: "co1", assignment_id: "a1", due_at: "2027-03-01T00:00:00Z" }];
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const r = await POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ courseId: "k1", repIds: ["rep1"], dueAt: soon }) }) as never);
    expect(await r.json()).toMatchObject({ assigned: 0, alreadyAssigned: 1 });
    const given = st.inserts.find(([t]) => t === "training_assignments");
    expect(given?.[1]).toEqual([{ company_id: "co1", scenario_id: "sc1", rep_id: "rep1", assigned_by: "mgr1", due_at: "2027-03-01T00:00:00Z" }]);
  });
  it("review 2026-11-26: moving a course's due date moves its practice that isn't done", async () => {
    st.who = { userId: "mgr1", companyId: "co1" };
    st.manager = true;
    st.tables.training_course_steps = [{ ...S(2, 1, "p1"), kind: "practice", scenario_id: "sc1", body: "" }, { ...S(2, 2, "p2"), kind: "practice", scenario_id: "sc2", body: "" }];
    st.tables.training_scenarios = [{ id: "sc1", company_id: "co1", pass_score: null }, { id: "sc2", company_id: "co1", pass_score: null }];
    st.tables.training_assignments = [{ id: "ta1", company_id: "co1", rep_id: "rep1", scenario_id: "sc1", due_at: "2026-12-01T00:00:00Z" }, { id: "ta2", company_id: "co1", rep_id: "rep1", scenario_id: "sc2", due_at: "2026-12-01T00:00:00Z" }];
    st.tables.training_attempts = [{ id: 1, company_id: "co1", assignment_id: "ta2", score: 50, applied: true, passed: null, created_at: "2026-11-26T00:00:00Z" }];
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const r = await PATCH(new Request("http://t/x", { method: "PATCH", body: JSON.stringify({ assignmentId: "a1", dueAt: soon }) }) as never);
    expect(r.status).toBe(200);
    const moved = st.inserts.find(([t]) => t === "training_due_changes");
    expect(moved?.[1]).toEqual([{ company_id: "co1", assignment_id: "ta1", due_at: soon, changed_by: "mgr1" }]); // ta2 is done: left alone
  });
  it("a removed (inactive) person can't be given a course, even by a direct call", async () => {
    st.who = { userId: "mgr1", companyId: "co1" };
    st.manager = true;
    st.tables.profiles = [{ id: "rep2", company_id: "co1", full_name: "Gone", status: "removed" }];
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const r = await POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ courseId: "k1", repIds: ["rep2"], dueAt: soon }) }) as never);
    expect(r.status).toBe(403);
    expect(st.inserts).toEqual([]);
  });
});

describe("POST assign a course: a failed course read (review 2026-12-20)", () => {
  it("is a 500 to retry, never \"Course not found\"", async () => {
    st.manager = true;
    st.who = { userId: "mgr1", companyId: "co1" };
    st.failOne = "training_courses";
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const due = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const r = await POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ courseId: "k1", repIds: ["rep1"], dueAt: due }) }) as never);
    expect(r.status).toBe(500);
    expect((await r.json()).error).toMatch(/Couldn't check that course/);
    err.mockRestore();
  });
});
