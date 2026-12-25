// @vitest-environment jsdom
/**
 * Cross-exam round 29. useDialog's Escape listener sits on document and runs for an Escape a field inside the dialog has
 * already handled. MentionInput (the feedback report's body) closes its @-suggestions on Escape with preventDefault and
 * no stopPropagation; the dialog still counts it as the person's first stray close, shows the note, and the person's
 * NEXT Escape (often a second press at the menu) closes the dialog and throws the report away. Fixed with
 * `escapeIsMine`: a handled Escape, an Escape mid-composition, and an Escape meant for a dialog opened on top are skipped.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import Modal from "@/components/ui/Modal";
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";
import { MentionInput } from "@/components/ui/MentionInput";

afterEach(() => cleanup());

function Report({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState("");
  return (
    <Modal open onClose={onClose} title="Report">
      <MentionInput aria-label="Body" value={v} onChange={setV} members={[{ id: "u1", fullName: "Alex Kim" }]} />
    </Modal>
  );
}

describe("an Escape a field inside the dialog already handled", () => {
  it("closing the @-menu is not spent as the dialog's one warning", () => {
    const onClose = vi.fn();
    render(<Report onClose={onClose} />);
    const box = screen.getByLabelText("Body") as HTMLTextAreaElement;
    fireEvent.input(box, { target: { value: "The export broke, ask @Al" } });
    fireEvent.change(box, { target: { value: "The export broke, ask @Al" } });
    expect(screen.getByText("Alex Kim")).toBeTruthy();
    // Escape at the menu: the menu closes (MentionInput handles it).
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByText("Alex Kim")).toBeNull();
    // The dialog should not have treated that as a stray close.
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });

  it("an Escape pressed while an input method is composing does not close or warn", () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} title="Add a note"><input aria-label="Note" /></Modal>);
    fireEvent.keyDown(screen.getByLabelText("Note"), { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText("Note"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function Stacked({ outer, inner }: { outer: () => void; inner: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Modal open onClose={outer} title="Outer">
      <input aria-label="Outer note" />
      <button type="button" onClick={() => setOpen(true)}>Open inner</button>
      <Modal open={open} onClose={() => { inner(); setOpen(false); }} title="Inner">
        <input aria-label="Inner note" />
      </Modal>
    </Modal>
  );
}

describe("a dialog opened from another dialog", () => {
  it("Escape closes the inner one alone, and the next Escape the outer one", () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(<Stacked outer={outer} inner={inner} />);
    fireEvent.click(screen.getByRole("button", { name: "Open inner" }));
    fireEvent.keyDown(screen.getByLabelText("Inner note"), { key: "Escape" });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText("Outer note"), { key: "Escape" });
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it("text typed in the outer dialog is not spent by an Escape that closes the inner one", () => {
    const outer = vi.fn();
    render(<Stacked outer={outer} inner={vi.fn()} />);
    const note = screen.getByLabelText("Outer note") as HTMLInputElement;
    fireEvent.input(note, { target: { value: "Half a sentence" } });
    fireEvent.click(screen.getByRole("button", { name: "Open inner" }));
    fireEvent.keyDown(screen.getByLabelText("Inner note"), { key: "Escape" });
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
    fireEvent.keyDown(note, { key: "Escape" });
    expect(outer).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
  });
});
