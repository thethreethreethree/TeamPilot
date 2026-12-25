// @vitest-environment jsdom
/**
 * Team passwords: a stray click on the backdrop must not wipe a half-typed title or password (2026-12-25). The backdrop
 * goes through `dialogRef.requestClose()`, which holds the first close once something was typed and shows
 * KEEP_TYPED_NOTE; the second click closes. A backdrop wired straight to `onClose` closes at once and loses the text,
 * which no other test caught.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";
import { TeamPasswordsDialog } from "../TeamPasswordsDialog";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Team passwords dialog: the backdrop keeps what was typed", () => {
  it("after typing a title, the first backdrop click keeps it open and says so; the second closes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ passwords: [] }), text: async () => "{}" })));
    const onClose = vi.fn();
    render(<TeamPasswordsDialog open onClose={onClose} />);
    await screen.findByText(/No team passwords yet/);
    const dialog = screen.getByRole("dialog", { name: "Team passwords" });
    fireEvent.input(screen.getByLabelText("Title"), { target: { value: "Door team" } });
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
