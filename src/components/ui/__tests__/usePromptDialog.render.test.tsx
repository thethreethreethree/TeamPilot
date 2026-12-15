// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { usePromptDialog, type PromptRequest } from "../usePromptDialog";

/** The product's own prompt: every field on one form, checked before it is sent, cancellable. */
afterEach(cleanup);

let pending: Promise<Record<string, string> | null> | null = null;
function Harness({ req }: { req: PromptRequest }) {
  const [ask, dialog] = usePromptDialog();
  return (
    <>
      <button type="button" onClick={() => (pending = ask(req))}>
        open
      </button>
      {dialog}
    </>
  );
}

const REQ: PromptRequest = {
  title: "Adjust SKU-1",
  submitLabel: "Post adjustment",
  fields: [
    { name: "delta", label: "Change", validate: (s) => (Number(s) ? null : "Enter a number other than 0.") },
    { name: "reason", label: "Why?", validate: (s) => (s.trim().length >= 3 ? null : "An adjustment needs a reason.") },
  ],
};

describe("usePromptDialog", () => {
  it("says what to fix next to each field and does not answer until both are right", async () => {
    render(<Harness req={REQ} />);
    fireEvent.click(screen.getByText("open"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    const alerts = screen.getAllByRole("alert").map((a) => a.textContent);
    expect(alerts).toEqual(["Enter a number other than 0.", "An adjustment needs a reason."]);
    fireEvent.change(screen.getByLabelText("Change"), { target: { value: "-3" } });
    fireEvent.change(screen.getByLabelText("Why?"), { target: { value: "damaged" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Post adjustment" }));
    });
    await expect(pending).resolves.toEqual({ delta: "-3", reason: "damaged" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("answers null when cancelled, and starts from the default value", async () => {
    render(<Harness req={{ title: "Revoke", fields: [{ name: "reason", label: "Reason", defaultValue: "Revoked by admin" }] }} />);
    fireEvent.click(screen.getByText("open"));
    expect((screen.getByLabelText("Reason") as HTMLInputElement).value).toBe("Revoked by admin");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    await expect(pending).resolves.toBeNull();
  });

  it("opens above the panels that ask it (chat widget z-[55], update banner z-[80], screenshot editor z-[90])", async () => {
    render(<Harness req={{ title: "Start a new conversation?", fields: [] }} />);
    fireEvent.click(screen.getByText("open"));
    const overlay = screen.getByRole("dialog").parentElement!;
    const z = Number(/z-\[(\d+)\]/.exec(overlay.className)?.[1] ?? /\bz-(\d+)\b/.exec(overlay.className)?.[1]);
    expect(z).toBeGreaterThan(90);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "OK" }));
    });
  });
});
