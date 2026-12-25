// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { useState } from "react";

/**
 * Cross-exam round 31: the screenshot editor's hold on its marks was spent by Escapes that were not for it: one a
 * popover above it had taken (a Learning Mode hint on its toolbar), one ending an input method's composition, and a
 * held-down Escape repeating. A new mark after the hold needs a fresh warning again.
 */
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
import { FeedbackScreenshotEditor } from "../FeedbackScreenshotEditor";
import { useDialogLayer } from "@/components/ui/useDialog";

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

async function draw(from: number, to: number) {
  const svg = await waitFor(() => {
    const s = document.querySelector("svg.absolute.inset-0");
    if (!s) throw new Error("not ready");
    return s;
  });
  const at = (type: string, x: number) => act(() => { svg.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: x })); });
  at("pointerdown", from);
  at("pointermove", to);
  at("pointerup", to);
}

async function withMark(extra?: React.ReactNode) {
  const onCancel = vi.fn();
  render(
    <>
      <FeedbackScreenshotEditor dataUrl="data:image/png;base64,x" onCancel={onCancel} onDone={vi.fn()} />
      {extra}
    </>,
  );
  await draw(10, 60);
  await waitFor(() => expect((screen.getByRole("button", { name: "Undo last annotation" }) as HTMLButtonElement).disabled).toBe(false));
  return onCancel;
}
const note = () => screen.queryByRole("status");

/** A popover opened above the editor that closes on its own Escape, as a Learning Mode hint does. */
function Popover() {
  const [open, setOpen] = useState(false);
  const mine = useDialogLayer(open);
  return (
    <>
      <button onClick={() => setOpen(true)}>hint</button>
      {open && (
        <div
          role="tooltip"
          ref={() => {
            const onKey = (e: KeyboardEvent) => {
              if (!mine(e)) return;
              e.preventDefault();
              setOpen(false);
              document.removeEventListener("keydown", onKey);
            };
            document.addEventListener("keydown", onKey);
          }}
        >
          tip
        </div>
      )}
    </>
  );
}

describe("screenshot editor Escape", () => {
  it("an Escape that closes a popover above the editor leaves its marks and its warning alone", async () => {
    const onCancel = await withMark(<Popover />);
    fireEvent.click(screen.getByText("hint"));
    expect(screen.getByRole("tooltip")).toBeTruthy();
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(note()).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
    expect(note()?.textContent).toMatch(/Kept open so you don.t lose your marks/);
  });

  it("an Escape ending an input method's composition (keyCode 229) is not the editor's", async () => {
    const onCancel = await withMark();
    fireEvent.keyDown(document, { key: "Escape", keyCode: 229 });
    expect(note()).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("a held-down Escape repeating does not throw the marks away", async () => {
    const onCancel = await withMark();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(document, { key: "Escape", repeat: true });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("a new mark after the warning needs a fresh warning", async () => {
    const onCancel = await withMark();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(note()).not.toBeNull();
    await draw(20, 80);
    await waitFor(() => expect(note()).toBeNull());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
  });

  // Cross-exam round 32 survivor FS1: an Escape something earlier already handled (a popover that left the layer stack
  // before the editor's listener ran) is not the editor's.
  it("an Escape already marked handled leaves the marks and the warning alone", async () => {
    const onCancel = await withMark();
    const takeFirst = (e: KeyboardEvent) => { if (e.key === "Escape") e.preventDefault(); };
    document.addEventListener("keydown", takeFirst, true);
    try {
      act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
      act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    } finally {
      document.removeEventListener("keydown", takeFirst, true);
    }
    expect(note()).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
  });
});
