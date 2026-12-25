// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { useRef } from "react";

/**
 * Cross-exam round 31: a menu or Learning Mode hint that closes on Escape now marks that Escape as handled, so a dialog
 * beneath (which skips a defaultPrevented Escape) leaves it alone even when its listener runs after the popover's has
 * already left the layer stack.
 */
vi.mock("@/components/learning/LearningModeProvider", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return { ...real, useLearningMode: () => ({ shouldRender: true, askJeff: vi.fn(), askJeffContext: null, closeAskJeff: vi.fn() }) };
});

import { FloatingMenu } from "../FloatingMenu";
import { LearningHint } from "@/components/learning/LearningHint";

afterEach(cleanup);

function escape(): KeyboardEvent {
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  act(() => {
    document.dispatchEvent(e);
  });
  return e;
}

function Menu({ onClose }: { onClose: () => void }) {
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

describe("a popover's Escape is marked as handled", () => {
  it("menu", async () => {
    const onClose = vi.fn();
    render(<Menu onClose={onClose} />);
    await screen.findByText("Copy link");
    expect(escape().defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Learning Mode hint", async () => {
    render(
      <LearningHint category="Files" title="Title" whatItIs="The file's name." why="Findable." how="Type it.">
        <input aria-label="Title" />
      </LearningHint>,
    );
    fireEvent.mouseEnter(screen.getByLabelText("Title").closest(".learning-hint-target") as HTMLElement);
    await screen.findByRole("tooltip");
    expect(escape().defaultPrevented).toBe(true);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("an Escape with no popover open is left unmarked", () => {
    render(<input aria-label="Plain" />);
    expect(escape().defaultPrevented).toBe(false);
  });
});
