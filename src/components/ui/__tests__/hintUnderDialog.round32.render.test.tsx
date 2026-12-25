// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { useState } from "react";

/**
 * Cross-exam round 32 survivor PO4: a Learning Mode hint acts on an Escape only while it is the top layer. A dialog
 * opened above an open hint takes the Escape; the hint (which marks its Escape handled) must not swallow it.
 */
vi.mock("@/components/learning/LearningModeProvider", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, useLearningMode: () => ({ shouldRender: true, askJeff: vi.fn(), askJeffContext: null, closeAskJeff: vi.fn() }) };
});

import { LearningHint } from "@/components/learning/LearningHint";
import Modal from "../Modal";

afterEach(cleanup);

describe("a hint under a dialog", () => {
  it("leaves the Escape to the dialog above it", async () => {
    const onDialogClose = vi.fn();
    function Wrapped() {
      const [dialog, setDialog] = useState(false);
      return (
        <>
          <LearningHint category="Files" title="Title" whatItIs="The file's name." why="Findable." how="Type it.">
            <input aria-label="Title" />
          </LearningHint>
          <button onClick={() => setDialog(true)}>Open details</button>
          <Modal open={dialog} onClose={onDialogClose} title="Details">
            <p>details</p>
          </Modal>
        </>
      );
    }
    render(<Wrapped />);
    fireEvent.mouseEnter(screen.getByLabelText("Title").closest(".learning-hint-target") as HTMLElement);
    await screen.findByRole("tooltip");
    fireEvent.click(screen.getByText("Open details"));
    await screen.findByRole("dialog");
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(onDialogClose).toHaveBeenCalledTimes(1);
  });
});
