// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { useState } from "react";
import { useDialog } from "../useDialog";
import { AddAgentDialog } from "@/components/team/AddAgentDialog";

/**
 * A dialog owes a keyboard user: Escape closes it, focus moves into it, Tab stays inside, and closing returns focus to
 * what opened it. Six hand-built dialogs had none of this (2026-12-15); they now share the hook <Modal> uses.
 */

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open it</button>
      {open && <Dlg onClose={() => setOpen(false)} />}
    </>
  );
}
function Dlg({ onClose }: { onClose: () => void }) {
  const ref = useDialog(onClose);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="Test dialog">
      <button type="button" aria-label="Close" onClick={onClose}>x</button>
      <input aria-label="Name" />
      <button type="button">Save</button>
    </div>
  );
}

const flushFrame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ passwords: [] }) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.style.overflow = ""; });

describe("useDialog", () => {
  it("moves focus to the first field, locks the page, closes on Escape and hands focus back", async () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open it" });
    opener.focus();
    fireEvent.click(opener);
    await flushFrame();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Name" }));
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe("");
  });

  it("keeps Tab inside the dialog", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Open it" }));
    await flushFrame();
    const save = screen.getByRole("button", { name: "Save" });
    save.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(save);
  });

  it("does nothing while the dialog is closed", () => {
    const onClose = vi.fn();
    function Closed() { useDialog(onClose, false); return null; }
    render(<Closed />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("a hand-built dialog uses it", () => {
  it("Add agent is announced as a dialog and closes on Escape", async () => {
    const onClose = vi.fn();
    render(<AddAgentDialog open onClose={onClose} onAdded={() => {}} />);
    expect(screen.getByRole("dialog", { name: "Add agent" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
