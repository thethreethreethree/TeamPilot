// @vitest-environment jsdom
/**
 * The C.A.R.E tool drawers (Summary, Dissect, Formulate, Ask Coach) share ToolPanelShell. A stray click on its backdrop
 * must not wipe a half-typed follow-up question (2026-12-25): the backdrop goes through `dialogRef.requestClose()`,
 * which holds the first close once something was typed and shows KEEP_TYPED_NOTE; the second click closes. A backdrop
 * wired straight to `onClose` closes at once and loses the text, which no other test caught. Exercised through Ask
 * Coach, the exported panel with a text field in the drawer.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { KEEP_TYPED_NOTE } from "@/components/ui/useDialog";
import { AskCoachCarePanel } from "../ConversationsApp";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("C.A.R.E tool drawer: the backdrop keeps what was typed", () => {
  it("after typing a follow-up, the first backdrop click keeps Ask Coach open and says so; the second closes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ response: { classification: "good", needsImprovement: false, affirmation: "Clear and kind.", conversationStarters: [] } }),
    })));
    const onClose = vi.fn();
    render(<AskCoachCarePanel conversationId="c1" draft="Thanks for waiting, here is the fix." onAcceptRevision={vi.fn()} onClose={onClose} />);
    const field = await screen.findByLabelText("Ask me anything about this draft", undefined, { timeout: 2000 });
    const dialog = screen.getByRole("dialog", { name: "Ask Coach" });
    fireEvent.input(field, { target: { value: "Is this too short?" } });
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText(KEEP_TYPED_NOTE)).toBeTruthy();
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
