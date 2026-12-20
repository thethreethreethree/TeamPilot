// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/** C-ENAB-44: practice suggested from what each rep misses most; nothing is assigned until the manager chooses. */
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
const scen = (id: string, title: string) => ({ id, title, persona: "p", situation: "s", focus: "f", channel: "phone", difficulty: "intermediate", length_min: 5, pass_score: 70, source_session_id: null, retired_at: null });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function serve(opts: { needsOk?: boolean; assignments?: unknown[]; posts?: unknown[]; partial?: boolean }) {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      opts.posts?.push(JSON.parse(String(init.body)));
      return json({ assigned: 1 });
    }
    if (url === "/api/coach/remote/scenarios") return json({ scenarios: [scen("sA", "Asking for the order"), scen("sB", "Opening")] });
    if (url === "/api/coach/remote/scenarios/stages") return json({ tags: [], stages: [] });
    if (url === "/api/coach/remote/scenarios/elements") return json({ items: [{ id: "close.ask", label: "Asks for the order" }], tags: [{ scenarioId: "sA", elementId: "close.ask" }] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments: opts.assignments ?? [] });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [{ id: "r1", full_name: "Dana" }, { id: "r2", full_name: "Lee" }] });
    if (url === "/api/coach/remote/rep-needs") return opts.needsOk === false ? json({}, false) : json({ reps: [{ repId: "r1", needs: [{ elementId: "close.ask", rate: 0.75, misses: 3, graded: 4 }] }, { repId: "r2", needs: [{ elementId: "close.ask", rate: 0.4, misses: 1, graded: 5 }] }], ...(opts.partial ? { truncated: true, readReps: 500, totalReps: 640 } : {}) });
    return json({}, false);
  }));
}

describe("TrainingManager — suggested practice", () => {
  it("suggests the scenario for a rep's frequent miss and assigns it, due in a week, only when chosen", async () => {
    const posts: Array<{ scenarioId: string; repIds: string[]; dueAt: string }> = [];
    serve({ posts });
    render(<TrainingManager />);
    const box = await screen.findByRole("region", { name: "Suggested practice" });
    await waitFor(() => expect(box.textContent).toContain("Dana"));
    expect(box.textContent).toContain("misses “Asks for the order” on 3 of 4 scored calls");
    expect(box.textContent).toContain("Asking for the order");
    expect(box.textContent).not.toContain("Lee");
    expect(posts).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Assign, due in a week" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ scenarioId: "sA", repIds: ["r1"] });
    const days = (Date.parse(posts[0]!.dueAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6);
    expect(days).toBeLessThan(8.1);
  });
  it("a rep who already has the scenario gets no suggestion, and the box says why there are none", async () => {
    serve({ assignments: [{ id: "a1", repId: "r1", repName: "Dana", dueAt: "2026-12-20T00:00:00Z", state: "due", best: null, scenario: { id: "sA", title: "Asking for the order", pass_score: 70 }, attempts: [] }] });
    render(<TrainingManager />);
    const box = await screen.findByRole("region", { name: "Suggested practice" });
    expect(box.textContent).toContain("No suggestions");
    expect(screen.queryByRole("button", { name: "Assign, due in a week" })).toBeNull();
  });
  it("says how many reps were read when the route stopped at its limit", async () => {
    serve({ partial: true });
    render(<TrainingManager />);
    const box = await screen.findByRole("region", { name: "Suggested practice" });
    await waitFor(() => expect(box.textContent).toContain("Read 500 of the 640 reps you can train"));
  });
  it("says nothing about a limit when every rep was read", async () => {
    serve({});
    render(<TrainingManager />);
    const box = await screen.findByRole("region", { name: "Suggested practice" });
    await waitFor(() => expect(box.textContent).toContain("Dana"));
    expect(box.textContent).not.toContain("reps you can train");
  });
  it("a failed read is said, never shown as no suggestions", async () => {
    serve({ needsOk: false });
    render(<TrainingManager />);
    const box = await screen.findByRole("region", { name: "Suggested practice" });
    expect(box.textContent).toContain("Couldn't read your team's scored calls");
    expect(box.textContent).not.toContain("No suggestions");
  });
});
