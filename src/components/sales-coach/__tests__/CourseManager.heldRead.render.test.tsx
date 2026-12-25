// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { CourseManager } from "../CourseManager";

/**
 * Sweep 2026-12-25: a new course whose Save got no answer was held until the editor changed, so a manager who wanted the
 * same course had to alter it. The courses are now read again: a new course with this title is this press; a read that
 * worked and does not show it offers Save course again anyway; a failed read holds Save behind Try again. The practice
 * scenarios line said to reopen the editor, which threw away the course being written; it has Try again.
 */
const FOUND = "The server did not answer, but the course was saved — now pick who takes it.";
const ABSENT = "The server did not answer, and the courses read again do not show this course, so it was probably not saved. Press Save course again anyway to save it.";
const FAILED = /^The server did not answer, so this course may have been saved, and the courses could not be read again\. Save course waits until Try again reads them, so it is not made twice\./;
const course = (id: string, title: string) => ({ id, title, summary: null, retired: false, version: 1, steps: [{ uid: "u", title: "Open", body: "Ask", kind: "lesson", scenarioId: null }] });

type Reads = Array<unknown[] | "fail">;
function serve(o: { first?: unknown[]; later: Reads; post?: "drop" | "pending"; posts?: Array<"drop" | { status: number; body: unknown }>; scenarios?: Array<"fail" | "ok"> }) {
  const st = { posts: 0, courseReads: 0, scenarioReads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
    const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (init?.method === "POST") {
      st.posts += 1;
      if (o.post === "pending") return new Promise(() => {});
      const a = o.posts?.[Math.min(st.posts - 1, o.posts.length - 1)];
      if (a && a !== "drop") return ok(a.body, a.status);
      throw new TypeError("Failed to fetch");
    }
    if (u.startsWith("/api/coach/remote/course-assignments")) return ok({ assignments: [] });
    if (u === "/api/coach/remote/assignable-reps") return ok({ members: [] });
    if (u.startsWith("/api/coach/remote/scenarios")) {
      const s = o.scenarios?.[Math.min(st.scenarioReads, (o.scenarios?.length ?? 1) - 1)] ?? "ok";
      st.scenarioReads += 1;
      if (s === "fail") throw new TypeError("Failed to fetch");
      return ok({ scenarios: [{ id: "sc1", title: "Price shopper", retired_at: null }] });
    }
    if (u.startsWith("/api/coach/remote/library")) return ok({ items: [] });
    st.courseReads += 1;
    if (st.courseReads === 1) return ok({ available: true, courses: o.first ?? [] });
    const r = o.later[Math.min(st.courseReads - 2, o.later.length - 1)];
    if (r === "fail") throw new TypeError("Failed to fetch");
    return ok({ available: true, courses: r });
  }));
  return st;
}
beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function write() {
  render(<CourseManager />);
  fireEvent.click(await screen.findByRole("button", { name: "New course" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Discovery" } });
  fireEvent.change(screen.getByLabelText("Lesson 1 title"), { target: { value: "Open" } });
  fireEvent.change(screen.getByLabelText("Lesson 1 text"), { target: { value: "Ask first" } });
}
const btn = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("CourseManager — a new course whose answer was lost", () => {
  it("a read showing a new course with this title says it was saved and goes to Assign", async () => {
    serve({ later: [[course("c9", "Discovery")]] });
    await write();
    fireEvent.click(btn("Save course"));
    expect((await screen.findByText(FOUND)).closest("[role=status]")).toBeTruthy();
    expect(screen.queryByLabelText("Title")).toBeNull();
    expect(screen.getByRole("button", { name: /Assign to 0 reps/ })).toBeTruthy();
  });

  it("a course with this title that was there before is not this press", async () => {
    serve({ first: [course("c1", "Discovery")], later: [[course("c1", "Discovery")]] });
    await write();
    fireEvent.click(btn("Save course"));
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Discovery");
  });

  it("a failed read holds Save; Try again that fails says so and keeps it held; one that works offers again anyway", async () => {
    const st = serve({ later: ["fail", "fail", []] });
    await write();
    fireEvent.click(btn("Save course"));
    const line = (await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement;
    expect(btn("Save course").disabled).toBe(true);
    expect(screen.queryByText(/The courses read after this save did not show it/)).toBeNull();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).textContent).toMatch(/It still did not load\./));
    expect(btn("Save course").disabled).toBe(true);
    expect(st.posts).toBe(1);
    fireEvent.click(within(screen.getByText(FAILED).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" }));
    expect((await screen.findByText(ABSENT)).closest("[role=alert]")).toBeTruthy();
    expect(btn("Save course again anyway").disabled).toBe(false);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Discovery");
  });

  it("a Try again whose read finds the course closes the editor and goes to Assign", async () => {
    serve({ later: ["fail", [course("c9", "Discovery")]] });
    await write();
    fireEvent.click(btn("Save course"));
    const line = (await screen.findByText(FAILED)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(FOUND)).toBeTruthy();
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("a read that does not show it says so once, not again under the button", async () => {
    serve({ later: [[]] });
    await write();
    fireEvent.click(btn("Save course"));
    await screen.findByText(ABSENT);
    expect(screen.getAllByText(/probably not saved/)).toHaveLength(1);
  });

  it("a later save's refusal is an alert of its own, with no Try again left from the held one", async () => {
    const st = serve({ later: ["fail"], posts: ["drop", { status: 400, body: { error: "A course needs a lesson with words." } }] });
    await write();
    fireEvent.click(btn("Save course"));
    await screen.findByText(FAILED);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Discovery two" } });
    fireEvent.click(btn("Save course"));
    const refused = await screen.findByText("A course needs a lesson with words.");
    expect(st.posts).toBe(2);
    expect(refused.getAttribute("role")).toBe("alert");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("a double click before the re-render saves once", async () => {
    const st = serve({ later: [[]], post: "pending" });
    await write();
    const b = btn("Save course");
    act(() => { b.click(); b.click(); });
    await waitFor(() => expect(st.posts).toBe(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(st.posts).toBe(1);
  });
});

describe("CourseManager — practice scenarios that did not load", () => {
  it("Try again reads them in place and keeps the course being written", async () => {
    const st = serve({ later: [[]], scenarios: ["fail", "ok"] });
    await write();
    const line = (await screen.findByText(/^Couldn't load your practice scenarios\./)).closest("[role=alert]") as HTMLElement;
    expect(line.textContent).not.toMatch(/Reopen/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Couldn't load your practice scenarios/)).toBeNull());
    expect(st.scenarioReads).toBe(2);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Discovery");
    expect((screen.getAllByRole("button", { name: "Practice" })[0] as HTMLButtonElement).disabled).toBe(false);
  });
});
