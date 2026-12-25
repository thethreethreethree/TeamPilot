// @vitest-environment jsdom
/**
 * Cross-exam round 30. Proofs written as it.fails: each passes while the defect exists.
 *
 * D1. An Escape another open surface handles is still taken by the dialog underneath. useDialog's Escape listener sits on
 * document and was registered when the dialog opened, so it runs BEFORE any listener a later surface adds to document.
 * `escapeIsMine` only skips an Escape that is already preventDefault-ed or meant for a later useKeepTyped layer; surfaces
 * that are not layers (the Cmd+K command palette, a LearningHint tooltip) close themselves on the same key afterwards.
 * Result: the Escape meant for the palette spends the dialog's one warning (or closes a dialog with nothing typed), and
 * the person's next Escape throws the typed text away. The round-29 MentionInput fix covered only a handler that runs
 * earlier (a React onKeyDown).
 *
 * D2. (INFERRED, Safari) An Escape pressed while an input method is composing arrives in Safari with isComposing=false
 * and keyCode 229. escapeIsMine checks isComposing only.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { useState, type ReactNode } from "react";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import Modal from "@/components/ui/Modal";
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard",
}));
const learning = vi.hoisted(() => ({ on: false }));
vi.mock("@/components/learning/LearningModeProvider", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    useLearningMode: () => ({ shouldRender: learning.on, askJeff: vi.fn(), askJeffContext: null, closeAskJeff: vi.fn() }),
  };
});

import CommandPalette from "@/components/layout/CommandPalette";

beforeAll(() => {
  // jsdom has no scrollIntoView; the palette calls it for its active row.
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? function () {};
});
afterEach(() => {
  cleanup();
  learning.on = false;
});

function Note({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <Modal open onClose={onClose} title="Write a note">
      <textarea aria-label="Note" />
      {children}
    </Modal>
  );
}

function openPalette() {
  act(() => {
    fireEvent.keyDown(document, { key: "k", metaKey: true });
  });
}

describe("D1: an Escape the command palette handles is taken by the dialog underneath", () => {
  it("Escape that closes the palette does not spend the dialog's one warning", () => {
    const onClose = vi.fn();
    render(
      <>
        <Note onClose={onClose} />
        <CommandPalette />
      </>,
    );
    const note = screen.getByLabelText("Note") as HTMLTextAreaElement;
    fireEvent.input(note, { target: { value: "Half a report" } });
    openPalette();
    const search = screen.getByPlaceholderText(/Type to search/);
    fireEvent.keyDown(search, { key: "Escape" });
    // The palette closed (its own handler ran)…
    expect(screen.queryByPlaceholderText(/Type to search/)).toBeNull();
    // …and the dialog should not have counted that Escape as a stray close. It does: the note is up, so the next
    // Escape closes the dialog and the typed text is gone.
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });

  it("Escape that closes the palette does not close a dialog beneath it", () => {
    const onClose = vi.fn();
    render(
      <>
        <Note onClose={onClose} />
        <CommandPalette />
      </>,
    );
    openPalette();
    fireEvent.keyDown(screen.getByPlaceholderText(/Type to search/), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("control: with no palette open, the same Escape is the dialog's (held once, then closes)", () => {
    const onClose = vi.fn();
    render(<Note onClose={onClose} />);
    const note = screen.getByLabelText("Note") as HTMLTextAreaElement;
    fireEvent.input(note, { target: { value: "Half a report" } });
    fireEvent.keyDown(note, { key: "Escape" });
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.keyDown(note, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("D1b: an Escape that dismisses a Learning Mode tooltip inside a dialog", () => {
  it("dismissing the tooltip does not spend the dialog's one warning", async () => {
    learning.on = true;
    const { LearningHint } = await import("@/components/learning/LearningHint");
    function WithHint() {
      const [v, setV] = useState("");
      return (
        <Modal open onClose={() => {}} title="Classify">
          <LearningHint category="Files" title="Title" whatItIs="The file's name." why="Findable." how="Type it." principle="Name it.">
            <input aria-label="Title" value={v} onChange={(e) => setV(e.target.value)} />
          </LearningHint>
        </Modal>
      );
    }
    render(<WithHint />);
    const title = screen.getByLabelText("Title") as HTMLInputElement;
    fireEvent.input(title, { target: { value: "Q3 pricing" } });
    fireEvent.change(title, { target: { value: "Q3 pricing" } });
    // Open the tooltip the way a keyboard user does (focus) or a touch user does (tap the wrapper).
    fireEvent.mouseEnter(title.closest(".learning-hint-target") as HTMLElement);
    expect(await screen.findByRole("tooltip")).toBeTruthy();
    fireEvent.keyDown(title, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
  });
});

describe("D2 (INFERRED, Safari): Escape during IME composition", () => {
  it("an Escape with keyCode 229 (Safari's composing key) does not close the dialog", () => {
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} title="Add a note"><input aria-label="Note" /></Modal>);
    fireEvent.keyDown(screen.getByLabelText("Note"), { key: "Escape", keyCode: 229, isComposing: false });
    expect(onClose).not.toHaveBeenCalled();
  });
});

// Supervisor round 30, IMPROVE 4: a menu inside a dialog closed on the same Escape as the dialog.
import { FloatingMenu } from "@/components/ui/FloatingMenu";
import { useRef } from "react";

function NoteWithMenu({ onClose }: { onClose: () => void }) {
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [menu, setMenu] = useState(false);
  return (
    <Modal open onClose={onClose} title="Write a note">
      <textarea aria-label="Note" />
      <button ref={anchor} onClick={() => setMenu(true)}>More</button>
      <FloatingMenu open={menu} anchorRef={anchor} onClose={() => setMenu(false)}>
        <button>Copy link</button>
      </FloatingMenu>
    </Modal>
  );
}

describe("a menu inside a dialog", () => {
  it("Escape closes the menu alone, and the dialog keeps its one warning", async () => {
    const onClose = vi.fn();
    render(<NoteWithMenu onClose={onClose} />);
    fireEvent.input(screen.getByLabelText("Note"), { target: { value: "half a thought" } });
    // Opened after the dialog, as a person opens it.
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(await screen.findByText("Copy link")).toBeTruthy();
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(screen.queryByText("Copy link")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(KEEP_TYPED_NOTE)).toBeNull();
    // The next Escape is the dialog's: held once, with the note.
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
