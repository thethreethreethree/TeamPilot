// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * The full could-not-load panel draws the page frame by default (header and Finance tabs), so a phone user is not left
 * without a menu, and Try again reloads the page (supervisor 2026-12-24; cross-examination found both untested).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: ({ title }: { title: string }) => <header data-testid="topbar">{title}</header> }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => <nav data-testid="finance-nav" /> }));

import FinanceLoadFailed from "../FinanceLoadFailed";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FinanceLoadFailed", () => {
  it("draws the header and Finance tabs by default, titled as the page", () => {
    render(<FinanceLoadFailed feature="Banking & Reconciliation" />);
    expect(screen.getByTestId("topbar").textContent).toBe("Banking & Reconciliation");
    expect(screen.getByTestId("finance-nav")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load Banking & Reconciliation");
  });

  it("inside a page's own frame it draws only the card", () => {
    render(<FinanceLoadFailed feature="Accounts Payable" framed={false} />);
    expect(screen.queryByTestId("topbar")).toBeNull();
    expect(screen.queryByTestId("finance-nav")).toBeNull();
  });

  it("Try again reloads the page", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(<FinanceLoadFailed feature="Tax & Compliance" />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
