// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Review 2026-12-15: a failed question stayed in the thread and the box was emptied, so the person retyped it and the
 * next ask sent two questions in a row as history. Pinned: a failure takes the turn back out and puts the words back.
 */
vi.mock("../LearningBulb", () => ({ LearningBulb: () => null }));
// One context object for every render: the panel's effects depend on it, so a fresh object per render loops.
const mode = vi.hoisted(() => ({ askJeffContext: { feature: "Pipeline" }, closeAskJeff: () => {} }));
vi.mock("../LearningModeProvider", () => ({ useLearningMode: () => mode }));
Element.prototype.scrollIntoView = vi.fn();
import { AskJeffPanel } from "../AskJeffPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Ask Jeff — a failed question", () => {
  it("is taken out of the thread, put back in the box, and the next ask sends it once", async () => {
    const bodies: Array<{ history: Array<{ role: string; content: string }> }> = [];
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return ++n === 1 ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ answer: "Here is how." }) };
    }));
    render(<AskJeffPanel />);
    const box = screen.getByLabelText("Ask Jeff about this feature") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "What is a stage?" } });
    fireEvent.click(screen.getByLabelText("Send message to Jeff"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/back in the box/);
    expect(box.value).toBe("What is a stage?");
    expect(screen.queryByText("What is a stage?")).toBeNull();
    fireEvent.click(screen.getByLabelText("Send message to Jeff"));
    await screen.findByText("Here is how.");
    expect(bodies[1]!.history.filter((t) => t.role === "user")).toHaveLength(1);
  });
});
