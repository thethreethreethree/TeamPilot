// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * 2026-12-25: a half-typed question to Jeff was thrown away by one Escape or a click on the dimmed side (the next open
 * starts empty). Once something is typed, the first stray close keeps the panel open and says so; a second closes it.
 */
vi.mock("../LearningBulb", () => ({ LearningBulb: () => null }));
const mode = vi.hoisted(() => ({ askJeffContext: { feature: "Pipeline" }, closeAskJeff: vi.fn() }));
vi.mock("../LearningModeProvider", () => ({ useLearningMode: () => mode }));
Element.prototype.scrollIntoView = vi.fn();
import { AskJeffPanel } from "../AskJeffPanel";
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";

afterEach(() => {
  cleanup();
  mode.closeAskJeff.mockClear();
});

describe("Ask Jeff: a half-typed question survives a stray close", () => {
  it("Escape with nothing typed closes at once", () => {
    render(<AskJeffPanel />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(mode.closeAskJeff).toHaveBeenCalledTimes(1);
  });

  it("after typing, the first Escape keeps it open and says so; the second closes", () => {
    render(<AskJeffPanel />);
    fireEvent.input(screen.getByLabelText("Ask Jeff about this feature"), { target: { value: "What is a stage?" } });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(mode.closeAskJeff).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(mode.closeAskJeff).toHaveBeenCalledTimes(1);
  });

  it("after typing, a click on the dimmed side is held the same way", () => {
    render(<AskJeffPanel />);
    fireEvent.input(screen.getByLabelText("Ask Jeff about this feature"), { target: { value: "What is a stage?" } });
    const backdrop = screen.getByRole("dialog", { name: "Ask Jeff" }).parentElement as HTMLElement;
    fireEvent.click(backdrop);
    expect(mode.closeAskJeff).not.toHaveBeenCalled();
    fireEvent.click(backdrop);
    expect(mode.closeAskJeff).toHaveBeenCalledTimes(1);
  });

  it("an Escape already handled inside, or pressed mid-composition, neither closes nor spends the warning", () => {
    render(<AskJeffPanel />);
    const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(mode.closeAskJeff).not.toHaveBeenCalled();
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(mode.closeAskJeff).toHaveBeenCalledTimes(1);
  });
});

describe("Ask Jeff: the conversation survives a stray close (supervisor round 30)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("after an answer, with the box empty, the first Escape is held with a note; the second closes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: "A stage is a step a deal moves through." }), { status: 200 })));
    render(<AskJeffPanel />);
    const box = screen.getByLabelText("Ask Jeff about this feature") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "What is a stage?" } });
    fireEvent.submit(box.closest("form")!);
    expect(await screen.findByText("A stage is a step a deal moves through.")).toBeTruthy();
    expect(box.value).toBe("");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(mode.closeAskJeff).not.toHaveBeenCalled();
    expect(screen.getByText(/lose this conversation with Jeff/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(mode.closeAskJeff).toHaveBeenCalledTimes(1);
  });
});
