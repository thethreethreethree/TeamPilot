// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * 2026-12-25: the feedback panel is mounted only while open, so one Escape or a click on the dimmed side threw away a
 * half-written report. Once something is typed, the first stray close keeps it open and says so; a second closes it.
 */
const toasts = vi.hoisted(() => ({ success: [] as string[][], error: [] as string[][] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (...a: string[]) => toasts.success.push(a), error: (...a: string[]) => toasts.error.push(a), info: vi.fn(), warn: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/lib/data/team", () => ({ fetchTeam: async () => ({ members: [] }) }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => ({ enabled: false }) }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/lib/coach/observe", () => ({ observePatterns: vi.fn() }));
vi.mock("../FeedbackScreenshotEditor", () => ({ FeedbackScreenshotEditor: () => null }));
import { FeedbackPanel } from "../FeedbackPanel";
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.success.length = 0;
  toasts.error.length = 0;
});

const LABEL = "One sentence — what happened or what you noticed";
const mount = () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  const onClose = vi.fn();
  render(<FeedbackPanel onClose={onClose} />);
  return onClose;
};

describe("Feedback panel: what was typed survives a stray close", () => {
  it("Escape with nothing typed closes at once", () => {
    const onClose = mount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("after typing, the first Escape keeps it open and says so; the second closes", () => {
    const onClose = mount();
    fireEvent.input(screen.getByLabelText(LABEL), { target: { value: "The export button does nothing" } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("after typing, a click on the dimmed side is held the same way", () => {
    const onClose = mount();
    fireEvent.input(screen.getByLabelText(LABEL), { target: { value: "The export button does nothing" } });
    fireEvent.click(screen.getByRole("button", { name: "Dismiss feedback" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss feedback" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("an Escape already handled inside, or pressed mid-composition, neither closes nor spends the warning", () => {
    const onClose = mount();
    const handled = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    handled.preventDefault();
    document.dispatchEvent(handled);
    fireEvent.keyDown(document, { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
