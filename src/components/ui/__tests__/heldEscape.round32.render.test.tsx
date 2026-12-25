// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { useRef } from "react";

/**
 * Supervisor round 32, broken 5: holding Escape closed any dialog and threw away what was typed. The first press was
 * held with the keep-what-you-typed note; the key's repeats then counted as the second press. Every dialog and popover
 * now takes only a fresh press.
 */
import Modal from "../Modal";
import { FloatingMenu } from "../FloatingMenu";

afterEach(cleanup);

describe("a held-down Escape", () => {
  it("does not close a dialog with typed text; a fresh second press does", async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Write a note">
        <textarea aria-label="Note" />
      </Modal>,
    );
    const note = await screen.findByLabelText("Note");
    fireEvent.input(note, { target: { value: "half a thought" } });
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(onClose).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i += 1) act(() => { fireEvent.keyDown(document, { key: "Escape", repeat: true }); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close an empty dialog either: only a fresh press closes", async () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Details">
        <p>details</p>
      </Modal>,
    );
    await screen.findByRole("dialog");
    act(() => { fireEvent.keyDown(document, { key: "Escape", repeat: true }); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close a popover", async () => {
    const onClose = vi.fn();
    function Menu() {
      const anchor = useRef<HTMLButtonElement | null>(null);
      return (
        <>
          <button ref={anchor}>More</button>
          <FloatingMenu open anchorRef={anchor} onClose={onClose}>
            <button>Copy link</button>
          </FloatingMenu>
        </>
      );
    }
    render(<Menu />);
    await screen.findByText("Copy link");
    fireEvent.keyDown(document, { key: "Escape", repeat: true });
    expect(onClose).not.toHaveBeenCalled();
  });
});
