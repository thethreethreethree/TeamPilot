// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AddAgentDialog } from "../AddAgentDialog";

/**
 * Supervisor round 28: with no answer, Add agent said "Check the team list before adding them again", but the list
 * behind the dialog was not read again, so there was nothing new to check. The dialog now asks its parent to read the
 * list again, and keeps what was typed.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Add agent with no answer", () => {
  it("asks the team list to read again, keeps the email, and does not call it added", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/api/team/add-member")) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ passwords: [] }), { status: 200 });
    }));
    const onAdded = vi.fn();
    const onMaybeAdded = vi.fn();
    render(<AddAgentDialog open onClose={() => {}} onAdded={onAdded} onMaybeAdded={onMaybeAdded} />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dana@co.com" } });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
    expect(await screen.findByText(/may have been added\. Check the team list before adding them again/)).toBeTruthy();
    expect(onMaybeAdded).toHaveBeenCalledTimes(1);
    expect(onAdded).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("dana@co.com");
  });
});
