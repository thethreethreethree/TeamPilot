// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Round 31 survivors CO3 and CO6. Saving an edited course writes a new version of it, so its Save is not held after
 * no answer (only a new course, a plain insert, is). And the no-answer mark from one Save never carries into the
 * next: a refusal after a released hold leaves Save on.
 */
import { CourseManager } from "../CourseManager";

const COURSE = {
  id: "c1", title: "Discovery", summary: null, retired: false, version: 1,
  steps: [{ uid: "u1", title: "Open", body: "Ask first", kind: "lesson", scenarioId: null }],
};
const st = { put: "drop" as "drop" | "ok", post: [] as Array<"drop" | "refuse"> };

function serve() {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: { method?: string }) => {
    const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (init?.method === "PUT") {
      if (st.put === "drop") throw new TypeError("Failed to fetch");
      return ok({ ok: true });
    }
    if (init?.method === "POST") {
      const next = st.post.shift() ?? "drop";
      if (next === "drop") throw new TypeError("Failed to fetch");
      return ok({ error: "A course needs at least one lesson with text." }, 400);
    }
    if (u.startsWith("/api/coach/remote/course-assignments")) return ok({ assignments: [] });
    if (u === "/api/coach/remote/assignable-reps") return ok({ members: [] });
    if (u.startsWith("/api/coach/remote/scenarios") || u.startsWith("/api/coach/remote/library")) return ok({ scenarios: [], items: [] });
    return ok({ available: true, courses: [COURSE] });
  }));
}
beforeEach(() => {
  window.localStorage.clear();
  st.put = "drop";
  st.post = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const save = () => screen.getByRole("button", { name: "Save course" }) as HTMLButtonElement;

describe("CourseManager save hold edges", () => {
  it("an edited course whose save got no answer keeps Save on", async () => {
    serve();
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit lessons" }));
    fireEvent.change(screen.getByLabelText("Lesson 1 text"), { target: { value: "Ask first, then listen" } });
    fireEvent.click(save());
    expect(await screen.findByText(/that may have saved/)).toBeTruthy();
    await waitFor(() => expect(save().disabled).toBe(false));
  });

  it("after a released hold, a refusal leaves Save on", async () => {
    serve();
    st.post = ["drop", "refuse"];
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "New course" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Discovery" } });
    fireEvent.change(screen.getByLabelText("Lesson 1 title"), { target: { value: "Open" } });
    fireEvent.change(screen.getByLabelText("Lesson 1 text"), { target: { value: "Ask first" } });
    fireEvent.click(save());
    expect(await screen.findByRole("button", { name: "Save course again anyway" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Discovery 2" } });
    fireEvent.click(save());
    expect(await screen.findByText("A course needs at least one lesson with text.")).toBeTruthy();
    await waitFor(() => expect(save().disabled).toBe(false));
  });
});
