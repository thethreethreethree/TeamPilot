// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));
import { ResolutionCaptureModal } from "../ResolutionCaptureModal";

/** Capture what you learned (audit 2026-12-15): it is a named dialog, and Escape closes it like every other dialog. */
afterEach(() => cleanup());

describe("ResolutionCaptureModal", () => {
  it("is a dialog named by its title, and Escape closes it", () => {
    const onClose = vi.fn();
    render(<ResolutionCaptureModal conversationId="c1" open onClose={onClose} onCaptured={() => {}} />);
    expect(screen.getByRole("dialog", { name: "Capture what you learned" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
