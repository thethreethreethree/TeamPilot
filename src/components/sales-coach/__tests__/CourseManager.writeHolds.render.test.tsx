// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { CourseManager } from "../CourseManager";

/**
 * Review round 44: an edited course's Save refused with 409 (someone saved it at the same moment) told the manager to
 * check the course as it is now, and nothing read it again. The list is read again, the open editor keeps what was
 * typed, and a read that fails says so with Try again.
 *
 * Sweep 2026-12-25: a retire, an assignment or a due date whose answer was lost said to check the list and was not held,
 * so a second press could do it twice. Each is held until a read of the courses and progress settles it.
 */
const LANDED = "The server did not answer, but the courses read again show the change went through.";
const ABSENT = "The server did not answer, and the courses read again do not show the change, so it probably did not go through. You can do it again anyway.";
const FAILED = /^The server did not answer, so the change may have gone through, and the courses could not be read again\. It waits until Try again reads them, so it is not done twice\./;
const CONFLICT = "Someone saved this course at the same moment, so this save was not made. Check the course as it is now, then save again.";

type Step = { uid: string; title: string; body: string; kind: "lesson"; scenarioId: null };
const lesson = (uid: string, title: string): Step => ({ uid, title, body: "Ask first", kind: "lesson", scenarioId: null });
const course = (id: string, title: string, o: { retired?: boolean; steps?: Step[] } = {}) => ({ id, title, summary: null, retired: o.retired ?? false, version: 1, steps: o.steps ?? [lesson("u1", "Open")] });
const prog = (id: string, courseId: string, repId: string, dueAt = "2026-12-30T23:59:00") => ({ id, courseId, repId, title: "Discovery", repName: "Ann", dueAt, done: 0, total: 1, state: "due", quizzes: [] });

type Read = { courses?: unknown[] | "fail"; progress?: unknown[] | "fail" };
type Write = "drop" | "pending" | { status: number; body: unknown };
/** The first read answers `first`; each read after it answers from `later` in turn (the last repeats). */
function serve(o: { first: { courses: unknown[]; progress?: unknown[] }; later: Read[]; writes: Write[] }) {
  const st = { writes: [] as Array<{ method: string; url: string; body: unknown }>, courseReads: 0 };
  let n = 0;
  const now = () => (n <= 1 ? o.first : o.later[Math.min(n - 2, o.later.length - 1)]!);
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string; body?: string }) => {
    const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (init?.method && init.method !== "GET") {
      const w = o.writes[Math.min(st.writes.length, o.writes.length - 1)]!;
      st.writes.push({ method: init.method, url: u, body: JSON.parse(init.body ?? "null") });
      if (w === "pending") return new Promise(() => {});
      if (w === "drop") throw new TypeError("Failed to fetch");
      return ok(w.body, w.status);
    }
    if (u === "/api/coach/remote/courses") {
      n += 1;
      st.courseReads += 1;
      const c = now().courses;
      if (c === "fail") throw new TypeError("Failed to fetch");
      return ok({ available: true, courses: c ?? o.first.courses });
    }
    if (u.startsWith("/api/coach/remote/course-assignments")) {
      const p = now().progress;
      if (p === "fail") throw new TypeError("Failed to fetch");
      return ok({ assignments: p ?? o.first.progress ?? [] });
    }
    if (u === "/api/coach/remote/assignable-reps") return ok({ members: [{ id: "r1", full_name: "Ann" }] });
    if (u.startsWith("/api/coach/remote/scenarios") || u.startsWith("/api/coach/remote/library")) return ok({ scenarios: [], items: [] });
    return ok({}, 404);
  }));
  return st;
}
beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const btn = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const listRetire = () => screen.getAllByRole("button", { name: /^Retire/ }).find((b) => !b.closest("form")) as HTMLButtonElement;
async function retire() {
  fireEvent.click(listRetire());
  fireEvent.submit((await screen.findByText("Reps who have it keep it; it can't be assigned again.")).closest("form")!);
}
async function openAssign() {
  render(<CourseManager />);
  fireEvent.click(await screen.findByRole("button", { name: "Assign" }));
  fireEvent.click(await screen.findByRole("button", { name: "Ann" }));
  fireEvent.change(screen.getByLabelText("Due"), { target: { value: "2026-12-30" } });
}

describe("CourseManager — an edited course's save refused because someone saved it at the same moment (409)", () => {
  it("reads the list again, which shows their version, and keeps what was typed in the editor", async () => {
    const st = serve({
      first: { courses: [course("c1", "Discovery")] },
      later: [{ courses: [course("c1", "Discovery", { steps: [lesson("u1", "Open"), lesson("u2", "Close")] })] }],
      writes: [{ status: 409, body: { error: CONFLICT } }],
    });
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit lessons" }));
    fireEvent.change(screen.getByLabelText("Lesson 1 title"), { target: { value: "Open strong" } });
    const reads = st.courseReads;
    fireEvent.click(btn("Save course"));
    const said = await screen.findByText(CONFLICT);
    expect(said.getAttribute("role")).toBe("alert");
    await waitFor(() => expect(st.courseReads).toBe(reads + 1));
    expect(await screen.findByText("2 lessons")).toBeTruthy();
    expect((screen.getByLabelText("Lesson 1 title") as HTMLInputElement).value).toBe("Open strong");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("a read that fails says so with Try again; a Try again that fails again says it still did not load; one that works leaves the plain sentence", async () => {
    serve({
      first: { courses: [course("c1", "Discovery")] },
      later: [{ courses: "fail" }, { courses: "fail" }, { courses: [course("c1", "Discovery", { steps: [lesson("u1", "Open"), lesson("u2", "Close")] })] }],
      writes: [{ status: 409, body: { error: CONFLICT } }],
    });
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit lessons" }));
    fireEvent.change(screen.getByLabelText("Lesson 1 title"), { target: { value: "Open strong" } });
    fireEvent.click(btn("Save course"));
    const line = (await screen.findByText(/The courses could not be read again, so the list may not show their save yet\./)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("2 lessons")).toBeTruthy();
    expect(screen.getByText(CONFLICT).getAttribute("role")).toBe("alert");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect((screen.getByLabelText("Lesson 1 title") as HTMLInputElement).value).toBe("Open strong");
  });
});

describe("CourseManager — a retire, assignment or due date whose answer was lost is held until a read settles it", () => {
  it("retire: a read showing it retired says it went through", async () => {
    serve({ first: { courses: [course("c1", "Discovery")] }, later: [{ courses: [course("c1", "Discovery", { retired: true })] }], writes: ["drop"] });
    render(<CourseManager />);
    await screen.findByText("Discovery");
    await retire();
    expect((await screen.findByText(LANDED)).getAttribute("role")).toBe("status");
  });

  it("retire: a read still showing it offers Retire again anyway, which sends once more", async () => {
    const st = serve({ first: { courses: [course("c1", "Discovery")] }, later: [{ courses: [course("c1", "Discovery")] }], writes: ["drop", { status: 200, body: { ok: true } }] });
    render(<CourseManager />);
    await screen.findByText("Discovery");
    await retire();
    expect((await screen.findByText(ABSENT)).getAttribute("role")).toBe("alert");
    expect(listRetire().textContent).toBe("Retire again anyway");
    expect(listRetire().disabled).toBe(false);
    await retire();
    await waitFor(() => expect(st.writes).toHaveLength(2));
    expect(await screen.findByText("Retired.")).toBeTruthy();
  });

  it("retire: a failed read holds Retire off; Try again that fails again says so; one that works settles it", async () => {
    const st = serve({ first: { courses: [course("c1", "Discovery")] }, later: [{ courses: "fail" }, { courses: "fail" }, { courses: [course("c1", "Discovery", { retired: true })] }], writes: ["drop"] });
    render(<CourseManager />);
    await screen.findByText("Discovery");
    await retire();
    const line = (await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement;
    expect(listRetire().disabled).toBe(true);
    expect(st.writes).toHaveLength(1);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    expect(listRetire().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(LANDED)).toBeTruthy();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it("assign: a read showing every rep holding it says it went through and closes the picker", async () => {
    serve({ first: { courses: [course("c1", "Discovery")] }, later: [{ progress: [prog("a1", "c1", "r1")] }], writes: ["drop"] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    expect(await screen.findByText(LANDED)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Assign to/ })).toBeNull();
  });

  it("assign: another course's assignment does not count; Assign again anyway sends once more", async () => {
    const st = serve({ first: { courses: [course("c1", "Discovery")] }, later: [{ progress: [prog("a1", "other", "r1")] }], writes: ["drop", { status: 200, body: { assigned: 1 } }] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    fireEvent.click(btn("Assign to 1 rep again anyway"));
    await waitFor(() => expect(st.writes).toHaveLength(2));
  });

  it("assign: a failed read holds Assign off", async () => {
    const st = serve({ first: { courses: [course("c1", "Discovery")] }, later: [{ progress: "fail" }], writes: ["drop"] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    await screen.findByText(FAILED);
    expect(btn("Assign to 1 rep").disabled).toBe(true);
    fireEvent.click(btn("Assign to 1 rep"));
    expect(st.writes).toHaveLength(1);
  });

  it("assign: a Try again whose read works and does not show it frees Assign again anyway", async () => {
    const st = serve({ first: { courses: [course("c1", "Discovery")] }, later: [{ progress: "fail" }, { progress: [] }], writes: ["drop", { status: 200, body: { assigned: 1 } }] });
    await openAssign();
    fireEvent.click(btn("Assign to 1 rep"));
    const line = (await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    const again = btn("Assign to 1 rep again anyway");
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(st.writes).toHaveLength(2));
  });

  it("assign: a double click before the re-render sends once", async () => {
    const st = serve({ first: { courses: [course("c1", "Discovery")] }, later: [{}], writes: ["pending"] });
    await openAssign();
    const b = btn("Assign to 1 rep");
    act(() => { b.click(); b.click(); });
    await waitFor(() => expect(st.writes).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(st.writes).toHaveLength(1);
  });

  it("due date: a read still showing the old day says it probably did not go through", async () => {
    serve({ first: { courses: [course("c1", "Discovery")], progress: [prog("a1", "c1", "r1")] }, later: [{ progress: [prog("a1", "c1", "r1")] }], writes: ["drop"] });
    render(<CourseManager />);
    const input = (await screen.findByLabelText("Due date for Ann, Discovery")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2027-01-05" } });
    fireEvent.blur(input);
    expect(await screen.findByText(ABSENT)).toBeTruthy();
  });

  it("due date: a read showing the new day says it went through", async () => {
    serve({ first: { courses: [course("c1", "Discovery")], progress: [prog("a1", "c1", "r1")] }, later: [{ progress: [prog("a1", "c1", "r1", "2027-01-05T23:59:00")] }], writes: ["drop"] });
    render(<CourseManager />);
    const input = (await screen.findByLabelText("Due date for Ann, Discovery")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2027-01-05" } });
    fireEvent.blur(input);
    expect(await screen.findByText(LANDED)).toBeTruthy();
  });

  it("due date: a failed read holds it, so leaving the box again does not send it twice", async () => {
    const st = serve({ first: { courses: [course("c1", "Discovery")], progress: [prog("a1", "c1", "r1")] }, later: [{ progress: "fail" }], writes: ["drop", { status: 200, body: { ok: true } }] });
    render(<CourseManager />);
    const input = (await screen.findByLabelText("Due date for Ann, Discovery")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2027-01-05" } });
    fireEvent.blur(input);
    await screen.findByText(FAILED);
    fireEvent.blur(input);
    await new Promise((r) => setTimeout(r, 30));
    expect(st.writes).toHaveLength(1);
  });
});
