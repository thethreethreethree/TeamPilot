// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { useRef, useState } from "react";

/**
 * Round 31 survivors UD3 and UD4: a popover acts on an Escape only while it is the top layer (a dialog opened above it
 * takes the key), and never on the Escape that ends an input method's composition.
 */
import { FloatingMenu } from "../FloatingMenu";
import Modal from "../Modal";

afterEach(cleanup);

describe("popover Escape and the layer stack", () => {
  it("a dialog opened above an open menu takes the Escape; the menu is left alone", async () => {
    const onMenuClose = vi.fn();
    const onDialogClose = vi.fn();
    function Wrapped() {
      const anchor = useRef<HTMLButtonElement | null>(null);
      const [dialog, setDialog] = useState(false);
      return (
        <>
          <button ref={anchor}>More</button>
          <FloatingMenu open anchorRef={anchor} onClose={onMenuClose}>
            <button onClick={() => setDialog(true)}>Open details</button>
          </FloatingMenu>
          <Modal open={dialog} onClose={onDialogClose} title="Details">
            <p>details</p>
          </Modal>
        </>
      );
    }
    render(<Wrapped />);
    fireEvent.click(await screen.findByText("Open details"));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(onDialogClose).toHaveBeenCalledTimes(1);
    expect(onMenuClose).not.toHaveBeenCalled();
  });

  it("an Escape with keyCode 229 does not close an open menu", async () => {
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
    fireEvent.keyDown(document, { key: "Escape", keyCode: 229 });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
