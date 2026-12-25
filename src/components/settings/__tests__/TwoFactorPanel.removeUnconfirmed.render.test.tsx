// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Sign-in codes (2026-12-24 sweep): an authenticator removed whose "what is left" check failed said to refresh the page.
 * The panel reads the list again itself, so the removed one leaves it, and the note stays.
 */
import { TwoFactorPanel } from "../TwoFactorPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const NOTE = "The authenticator was removed, but we couldn't confirm what is left, so signing in still asks for a code.";

function serve(del: { status: number; body: unknown }) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return new Response(JSON.stringify(del.body), { status: del.status });
    reads += 1;
    const factors = reads === 1 ? [{ id: "f1", name: "Phone", status: "verified" }, { id: "f2", name: "Tablet", status: "verified" }] : [{ id: "f2", name: "Tablet", status: "verified" }];
    return new Response(JSON.stringify({ factors }));
  }));
  return () => reads;
}

describe("Sign-in codes: removing one when what is left cannot be confirmed", () => {
  it("says so, reads the list again, and the removed one leaves it", async () => {
    const reads = serve({ status: 502, body: { error: NOTE, removed: true } });
    render(<TwoFactorPanel />);
    await screen.findByText("Phone");
    fireEvent.click(screen.getAllByRole("button", { name: /Remove/ })[0]!);
    expect(await screen.findByText(NOTE)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Phone")).toBeNull());
    expect(screen.getByText("Tablet")).toBeTruthy();
    expect(reads()).toBe(2);
  });

  it("a refusal that removed nothing does not read the list again", async () => {
    const reads = serve({ status: 403, body: { error: "Couldn't remove it. Sign in again with a code first, then try." } });
    render(<TwoFactorPanel />);
    await screen.findByText("Phone");
    fireEvent.click(screen.getAllByRole("button", { name: /Remove/ })[0]!);
    expect(await screen.findByText("Couldn't remove it. Sign in again with a code first, then try.")).toBeTruthy();
    expect(screen.getByText("Phone")).toBeTruthy();
    expect(reads()).toBe(1);
  });
});
