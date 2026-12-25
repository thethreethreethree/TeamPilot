// @vitest-environment jsdom
/**
 * The keep-what-was-typed rule, case by case (cross-exam round 29 found these untested): typing counts only inside the
 * dialog; a field that has since left the dialog no longer holds it; a contenteditable counts like a text box; and
 * reopening a dialog starts clean, so last time's typing does not hold this time's close.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import Modal from "@/components/ui/Modal";
import { KEEP_TYPED_NOTE, useDialog } from "@/components/ui/useDialog";

afterEach(() => cleanup());

describe("what counts as typing in the dialog", () => {
  it("typing outside the dialog does not hold its close", () => {
    const onClose = vi.fn();
    render(
      <>
        <input aria-label="Page search" />
        <Modal open onClose={onClose} title="Report"><input aria-label="Body" /></Modal>
      </>,
    );
    fireEvent.input(screen.getByLabelText("Page search"), { target: { value: "invoices" } });
    fireEvent.keyDown(screen.getByLabelText("Body"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });

  it("a contenteditable counts like a text box", () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} title="Report"><div aria-label="Rich body" contentEditable suppressContentEditableWarning /></Modal>);
    const box = screen.getByLabelText("Rich body");
    // jsdom does not implement isContentEditable; give the element what a browser reports.
    Object.defineProperty(box, "isContentEditable", { configurable: true, get: () => true });
    box.textContent = "Half a sentence";
    fireEvent.input(box);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
  });

  it("a typed field that has since left the dialog no longer holds it", () => {
    const onClose = vi.fn();
    function Steps() {
      const [step, setStep] = useState(1);
      return (
        <Modal open onClose={onClose} title="Steps">
          {step === 1 ? <input aria-label="Step one" /> : <p>Step two</p>}
          <button type="button" onClick={() => setStep(2)}>Next</button>
        </Modal>
      );
    }
    render(<Steps />);
    fireEvent.input(screen.getByLabelText("Step one"), { target: { value: "typed then moved on" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Next" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("reopening the dialog starts clean: last time's typing does not hold this close", () => {
    const onClose = vi.fn();
    function Reopen() {
      const [open, setOpen] = useState(true);
      const [v, setV] = useState("");
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Reopen</button>
          <button type="button" onClick={() => setOpen(false)}>Shut</button>
          <Modal open={open} onClose={() => { onClose(); setOpen(false); }} title="Keep">
            <input aria-label="Kept text" value={v} onChange={(e) => setV(e.target.value)} />
            <button type="button" onClick={() => setV("")}>Clear</button>
          </Modal>
        </>
      );
    }
    render(<Reopen />);
    const box = screen.getByLabelText("Kept text") as HTMLInputElement;
    fireEvent.input(box, { target: { value: "first time" } });
    fireEvent.change(box, { target: { value: "first time" } });
    // Shut it without the Escape rule, then reopen with the field filled in by the page, not typed this time.
    fireEvent.click(screen.getByRole("button", { name: "Shut", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "Reopen", hidden: true }));
    fireEvent.keyDown(screen.getByLabelText("Kept text"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });

  it("typing outside the dialog after the note does not re-arm the hold: the next Escape closes", () => {
    const onClose = vi.fn();
    render(
      <>
        <input aria-label="Page search" />
        <Modal open onClose={onClose} title="Report"><input aria-label="Body" /></Modal>
      </>,
    );
    fireEvent.input(screen.getByLabelText("Body"), { target: { value: "The export broke" } });
    fireEvent.keyDown(screen.getByLabelText("Body"), { key: "Escape" });
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Page search"), { target: { value: "x" } });
    fireEvent.keyDown(screen.getByLabelText("Body"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a dialog whose fields stay mounted while it is closed starts clean when opened again", () => {
    const onClose = vi.fn();
    function Drawer() {
      const [open, setOpen] = useState(true);
      const ref = useDialog<HTMLDivElement>(() => { onClose(); setOpen(false); }, open);
      return (
        <>
          <button type="button" onClick={() => setOpen((o) => !o)}>Toggle</button>
          <div ref={ref} role="dialog" aria-label="Drawer" hidden={!open}>
            <input aria-label="Drawer note" />
          </div>
        </>
      );
    }
    render(<Drawer />);
    const note = screen.getByLabelText("Drawer note") as HTMLInputElement;
    fireEvent.input(note, { target: { value: "typed last time" } });
    fireEvent.click(screen.getByRole("button", { name: "Toggle", hidden: true }));
    fireEvent.click(screen.getByRole("button", { name: "Toggle", hidden: true }));
    expect(screen.getByLabelText("Drawer note")).toBe(note);
    fireEvent.keyDown(note, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

