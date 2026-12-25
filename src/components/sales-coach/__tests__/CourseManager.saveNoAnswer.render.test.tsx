// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Saving a new course is a plain insert, so a second Save after an answer that never came made a second course. No
 * answer, or a gateway page with no sentence, now says it may have saved and reads the courses again; the editor keeps
 * what was written. A refusal in the route's words stays a refusal.
 */
import { CourseManager, COURSE_NO_ANSWER } from "../CourseManager";
const ABSENT = "The server did not answer, and the courses read again do not show this course, so it was probably not saved. Press Save course again anyway to save it.";

type Post = "throw" | { status: number; body: unknown };
function serve(post: Post) {
  const st = { courseReads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
    const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (init?.method === "POST") {
      if (post === "throw") throw new TypeError("Failed to fetch");
      return ok(post.body, post.status);
    }
    if (u.startsWith("/api/coach/remote/course-assignments")) return ok({ assignments: [] });
    if (u === "/api/coach/remote/assignable-reps") return ok({ members: [] });
    if (u.startsWith("/api/coach/remote/scenarios") || u.startsWith("/api/coach/remote/library")) return ok({ scenarios: [], items: [] });
    st.courseReads++;
    return ok({ available: true, courses: [] });
  }));
  return st;
}
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function saveCourse() {
  render(<CourseManager />);
  fireEvent.click(await screen.findByRole("button", { name: "New course" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Discovery" } });
  fireEvent.change(screen.getByLabelText("Lesson 1 title"), { target: { value: "Open" } });
  fireEvent.change(screen.getByLabelText("Lesson 1 text"), { target: { value: "Ask first" } });
  fireEvent.click(screen.getByRole("button", { name: "Save course" }));
}

describe("CourseManager — a save with no answer", () => {
  it.each<[string, Post]>([["a dropped connection", "throw"], ["a gateway page", { status: 504, body: {} }]])("%s: reads the courses again, keeps the editor", async (_l, post) => {
    const st = serve(post);
    await saveCourse();
    expect(await screen.findByText(ABSENT)).toBeTruthy();
    await waitFor(() => expect(st.courseReads).toBeGreaterThanOrEqual(2));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Discovery");
  });
  it.each<[string, Post]>([["a dropped connection", "throw"], ["a gateway page", { status: 504, body: {} }]])("%s: a read that does not show it offers Save course again anyway, the same words, which saves once more", async (_l, post) => {
    const st = serve(post);
    const posts = () => (fetch as unknown as { mock: { calls: Array<[string, { method?: string }?]> } }).mock.calls.filter((c) => c[1]?.method === "POST").length;
    await saveCourse();
    expect((await screen.findByText(ABSENT)).closest("[role=alert]")).toBeTruthy();
    await waitFor(() => expect(st.courseReads).toBeGreaterThanOrEqual(2));
    const save = screen.getByRole("button", { name: "Save course again anyway" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Discovery");
    fireEvent.click(save);
    await waitFor(() => expect(posts()).toBe(2));
    // A changed editor is a new save: its button is plain Save course.
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Discovery 2" } });
    expect(screen.getByRole("button", { name: "Save course" })).toBeTruthy();
  });
  it("a refusal does not hold Save", async () => {
    serve({ status: 400, body: { error: "A course needs at least one lesson with text." } });
    await saveCourse();
    await screen.findByText("A course needs at least one lesson with text.");
    await waitFor(() => expect((screen.getByRole("button", { name: "Save course" }) as HTMLButtonElement).disabled).toBe(false));
  });
  it("a refusal says the route's words", async () => {
    serve({ status: 400, body: { error: "A course needs at least one lesson with text." } });
    await saveCourse();
    expect(await screen.findByText("A course needs at least one lesson with text.")).toBeTruthy();
    expect(screen.queryByText(COURSE_NO_ANSWER)).toBeNull();
  });
});
