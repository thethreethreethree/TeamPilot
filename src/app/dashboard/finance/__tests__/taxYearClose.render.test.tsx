// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Year-end close (review 2026-12-17): it asked through window.confirm and called the year a "fiscal year", while the
 * close always covers January to December. It now asks in the app's dialog, names the calendar window, and Cancel
 * sends nothing.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));

import TaxPage from "../tax/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stub() {
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST") { posts.push(String(u)); return new Response(JSON.stringify({ entryId: "e1" }), { status: 200 }); }
    if (String(u).includes("/accounts")) return new Response(JSON.stringify({ accounts: [{ id: "a1", code: "1000", name: "Cash", type: "asset" }] }), { status: 200 });
    if (String(u).includes("/tax-codes")) return new Response(JSON.stringify({ taxCodes: [] }), { status: 200 });
    return new Response(JSON.stringify({ report: null }), { status: 200 });
  }));
  vi.stubGlobal("confirm", vi.fn(() => true));
  return posts;
}

describe("Year-end close", () => {
  it("asks in the app's dialog, names January to December, and Cancel sends nothing", async () => {
    const posts = stub();
    render(<TaxPage />);
    fireEvent.change(await screen.findByLabelText("Year to close"), { target: { value: "2025" } });
    fireEvent.click(screen.getByRole("button", { name: /Close year/ }));
    expect(await screen.findByText(/Close 2025 \(January 1 to December 31, 2025\)\?/)).toBeTruthy();
    expect(window.confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText(/January 1 to December 31, 2025/)).toBeNull());
    expect(posts).toEqual([]);
  });

  it("confirming closes that year", async () => {
    const posts = stub();
    render(<TaxPage />);
    fireEvent.change(await screen.findByLabelText("Year to close"), { target: { value: "2025" } });
    fireEvent.click(screen.getByRole("button", { name: /Close year/ }));
    await screen.findByText(/January 1 to December 31, 2025/);
    const buttons = screen.getAllByRole("button", { name: "Close year" });
    fireEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(posts).toEqual(["/api/finance/close-year"]));
  });

  it("says years run January to December", async () => {
    stub();
    render(<TaxPage />);
    expect(await screen.findByText(/Years here run January 1 to December 31/)).toBeTruthy();
  });
});
