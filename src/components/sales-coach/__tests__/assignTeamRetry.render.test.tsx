// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";
import { CourseManager } from "../CourseManager";

/**
 * 2026-12-24 sweep: Training and Courses said "Refresh to assign" when the team could not be read, and the suggested
 * practice line had nothing to press. Each now has Try again, which reads once more and fills the picker.
 */
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
const scen = { id: "sA", title: "Asking for the order", persona: "p", situation: "s", focus: "f", channel: "phone", difficulty: "intermediate", length_min: 5, pass_score: 70, source_session_id: null, retired_at: null };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;

describe("TrainingManager failure lines offer Try again", () => {
  function serve(down: Set<string>) {
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/coach/remote/scenarios") return json({ scenarios: [scen] });
      if (url === "/api/coach/remote/scenarios/stages") return json({ tags: [], stages: [] });
      if (url === "/api/coach/remote/scenarios/elements") return json({ items: [{ id: "close.ask", label: "Asks for the order" }], tags: [{ scenarioId: "sA", elementId: "close.ask" }] });
      if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
      if (url === "/api/coach/remote/assignable-reps") return down.has("reps") ? json({}, false) : json({ members: [{ id: "r1", full_name: "Dana" }] });
      if (url === "/api/coach/remote/rep-needs") return down.has("needs") ? json({}, false) : json({ reps: [{ repId: "r1", needs: [{ elementId: "close.ask", rate: 0.75, misses: 3, graded: 4 }] }] });
      return json({}, false);
    }));
  }
  it("the team line in Assign reads again and offers the team", async () => {
    const down = new Set(["reps"]);
    serve(down);
    render(<TrainingManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Assign" }));
    const line = await lineOf(/Couldn.t load your team, so no one can be assigned yet/);
    expect(line.textContent).not.toMatch(/Refresh/);
    down.delete("reps");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load your team/)).toBeNull());
    expect(screen.getByRole("button", { name: "Dana", pressed: false })).toBeTruthy();
  });
  it("the suggestions line reads the scored calls again and shows the suggestion", async () => {
    const down = new Set(["needs"]);
    serve(down);
    render(<TrainingManager />);
    const line = await lineOf(/Couldn.t read your team.s scored calls/);
    down.delete("needs");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    const box = await screen.findByRole("region", { name: "Suggested practice" });
    await vi.waitFor(() => expect(box.textContent).toContain("misses “Asks for the order” on 3 of 4 scored calls"));
  });
});

describe("CourseManager team line offers Try again", () => {
  it("reads the team again and offers it", async () => {
    let down = true;
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (u.startsWith("/api/coach/remote/course-assignments")) return json({ assignments: [] });
      if (u === "/api/coach/remote/assignable-reps") return down ? json({}, false) : json({ members: [{ id: "r1", full_name: "Dana" }] });
      if (u.startsWith("/api/coach/remote/scenarios") || u.startsWith("/api/coach/remote/library")) return json({ scenarios: [], items: [] });
      return json({ available: true, courses: [{ id: "k1", title: "Discovery", summary: null, retired: false, version: 1, steps: [{ uid: "x", title: "A", body: "a", kind: "lesson", scenarioId: null }] }] });
    }));
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Assign" }));
    const line = await lineOf(/Couldn.t load your team, so no one can be assigned yet/);
    down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load your team/)).toBeNull());
    expect(await within(screen.getByLabelText("Assign Discovery")).findByText("Dana")).toBeTruthy();
  });
});
