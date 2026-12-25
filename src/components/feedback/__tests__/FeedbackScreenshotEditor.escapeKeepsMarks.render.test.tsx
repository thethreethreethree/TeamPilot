// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Supervisor round 30: Escape in the screenshot editor threw away every mark and label with no hold. With marks on the
 * picture the first Escape is now held with a note; a second closes; Cancel still closes at once.
 */
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
import { FeedbackScreenshotEditor } from "../FeedbackScreenshotEditor";

class LoadedImage {
  naturalWidth = 1000;
  naturalHeight = 1000;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_v: string) { setTimeout(() => this.onload?.(), 0); }
}
let rect: typeof Element.prototype.getBoundingClientRect;
beforeEach(() => {
  vi.stubGlobal("Image", LoadedImage);
  rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Element.prototype.getBoundingClientRect = rect; });

async function drawArrow() {
  const svg = await waitFor(() => {
    const s = document.querySelector("svg.absolute.inset-0");
    if (!s) throw new Error("not ready");
    return s;
  });
  // jsdom has no PointerEvent: a MouseEvent of the pointer type carries the coordinates React reads.
  const at = (type: string, x: number) => act(() => { svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: x })); });
  at("pointerdown", 10);
  at("pointermove", 60);
  at("pointerup", 60);
}

describe("screenshot editor: a stray Escape keeps the marks", () => {
  it("with nothing drawn, Escape closes at once", async () => {
    const onCancel = vi.fn();
    render(<FeedbackScreenshotEditor dataUrl="data:image/png;base64,x" onCancel={onCancel} onDone={vi.fn()} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("with a mark, the first Escape is held with a note and the second closes", async () => {
    const onCancel = vi.fn();
    render(<FeedbackScreenshotEditor dataUrl="data:image/png;base64,x" onCancel={onCancel} onDone={vi.fn()} />);
    await drawArrow();
    await waitFor(() => expect((screen.getByRole("button", { name: "Undo last annotation" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByText(/Kept open so you don.t lose your marks/)).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Cancel closes at once, marks or not", async () => {
    const onCancel = vi.fn();
    render(<FeedbackScreenshotEditor dataUrl="data:image/png;base64,x" onCancel={onCancel} onDone={vi.fn()} />);
    await drawArrow();
    fireEvent.click(screen.getByTitle("Cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
