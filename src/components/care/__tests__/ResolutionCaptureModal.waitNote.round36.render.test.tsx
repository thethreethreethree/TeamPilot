// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: ReactNode }) => children }));
import { ResolutionCaptureModal } from "../ResolutionCaptureModal";

/**
 * Cross-exam round 36 (M32): the "can be closed once that is done" note belongs to the save during which Escape was
 * pressed. The next save starts without it.
 */
const NOTE = "Saving the capture. It can be closed once that is done.";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Capture & resolve: the wait note (round 36)", () => {
  it("is gone during the next save", async () => {
    const answers: Array<(r: Response) => void> = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => answers.push(r))));
    render(<ResolutionCaptureModal conversationId="c1" open onClose={() => {}} onCaptured={() => {}} />);
    fireEvent.change(screen.getByLabelText("What was the actual issue?"), { target: { value: "Refund was stuck in review" } });
    fireEvent.change(screen.getByLabelText("What worked?"), { target: { value: "Escalated to billing lead" } });
    fireEvent.click(screen.getByRole("button", { name: /Capture & resolve/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText(NOTE)).toBeTruthy();
    await act(async () => { answers[0]!(new Response(JSON.stringify({ error: "Write a little more about what worked." }), { status: 400 })); });
    expect(await screen.findByText("Write a little more about what worked.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Capture & resolve/ }));
    expect(answers).toHaveLength(2);
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
