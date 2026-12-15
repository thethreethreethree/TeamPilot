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
    const bodies: Array<{ history: Array<{ role: string; content: string }>; userQuestion: string }> = [];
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
    expect(bodies[1]!.history).toEqual([]);
    expect(bodies[1]!.userQuestion).toBe("What is a stage?");
  });
});

describe("Ask Jeff — a long conversation", () => {
  it("keeps answering past the 6th question: history is the earlier turns only, never over the route's 12", async () => {
    const bodies: Array<{ history: Array<{ role: string; content: string }>; userQuestion: string }> = [];
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ answer: `Answer ${++n}` }) };
    }));
    render(<AskJeffPanel />);
    const box = screen.getByLabelText("Ask Jeff about this feature") as HTMLInputElement;
    for (let i = 1; i <= 8; i++) {
      fireEvent.change(box, { target: { value: `Question ${i}` } });
      fireEvent.click(screen.getByLabelText("Send message to Jeff"));
      await screen.findByText(`Answer ${i}`);
    }
    expect(bodies.map((b) => b.history.length)).toEqual([0, 2, 4, 6, 8, 10, 12, 12]);
    expect(bodies[7]!.history[0]).toEqual({ role: "user", content: "Question 2" });
    expect(bodies[7]!.history.some((t) => t.content === "Question 8")).toBe(false);
  });
});
