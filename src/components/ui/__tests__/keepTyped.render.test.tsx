// @vitest-environment jsdom
/**
 * 2026-12-25: most dialogs keep their fields only while open, so an Escape or a stray backdrop click wiped a
 * half-written note with no way back (the same shape as the extension sign-in that wiped the Formulate box). Once the
 * person has typed and the text is still there, the first Escape or backdrop click keeps the dialog open and says so;
 * a second one closes it. Close is deliberate and closes at once. A field the dialog filled in itself does not count.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import Modal from "@/components/ui/Modal";
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";
import { AddAgentDialog } from "@/components/team/AddAgentDialog";

afterEach(() => cleanup());

function Form({ onClose, prefill = "" }: { onClose: () => void; prefill?: string }) {
  return (
    <Modal open onClose={onClose} title="New note">
      <textarea aria-label="Note" defaultValue={prefill} />
      <input aria-label="Agree" type="checkbox" />
    </Modal>
  );
}

const backdrop = () => screen.getByRole("dialog").parentElement as HTMLElement;

describe("a dialog with typed text is not closed by a stray key or click", () => {
  it("with nothing typed, Escape closes at once", () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });

  it("after typing, the first Escape keeps it open and says so; the second closes", () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    fireEvent.input(screen.getByLabelText("Note"), { target: { value: "half a thought" } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(KEEP_TYPED_NOTE);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });

  it("after typing, the first backdrop click keeps it open; the second closes", () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    fireEvent.input(screen.getByLabelText("Note"), { target: { value: "half a thought" } });
    fireEvent.click(backdrop());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.click(backdrop());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the Close button closes at once, even with text typed", () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    fireEvent.input(screen.getByLabelText("Note"), { target: { value: "half a thought" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("text typed and then cleared away does not hold it", () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    const box = screen.getByLabelText("Note");
    fireEvent.input(box, { target: { value: "x" } });
    fireEvent.input(box, { target: { value: "  " } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a field the dialog filled in itself does not hold it, nor does a checkbox", () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} prefill="from the server" />);
    fireEvent.click(screen.getByLabelText("Agree"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("typing again after the note takes it away, so the next stray close is held again", () => {
    const onClose = vi.fn();
    render(<Form onClose={onClose} />);
    const box = screen.getByLabelText("Note");
    fireEvent.input(box, { target: { value: "one" } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.input(box, { target: { value: "one two" } });
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
  });

  it("the note goes away when the dialog closes", () => {
    const { rerender } = render(<Modal open onClose={() => {}} title="t"><textarea aria-label="Note" /></Modal>);
    fireEvent.input(screen.getByLabelText("Note"), { target: { value: "x" } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    rerender(<Modal open={false} onClose={() => {}} title="t"><textarea aria-label="Note" /></Modal>);
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });

  it("a hand-built dialog's backdrop is held the same way (add agent)", () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
    const onClose = vi.fn();
    render(<AddAgentDialog open onClose={onClose} onAdded={() => {}} />);
    const dialog = screen.getByRole("dialog", { name: "Add agent" });
    const field = dialog.querySelector("input:not([type=checkbox]):not([type=radio])") as HTMLInputElement;
    fireEvent.input(field, { target: { value: "someone@example.com" } });
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
