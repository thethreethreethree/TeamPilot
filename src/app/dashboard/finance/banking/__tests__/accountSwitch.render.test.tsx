// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Picking a different bank account must not leave the last account's lines on screen under the new name while
 * the new lines load, nor say "No transactions imported yet" for lines that have not arrived (supervisor review
 * 2026-12-24). The second account's read is held so the in-between state can be looked at.
 */

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import BankingPage from "../page";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const txn = (id: string, description: string) => ({ id, txn_date: "2026-12-01", amount: 10, description, status: "unmatched" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Banking — switching accounts", () => {
  it("clears the old account's lines and says it is loading until the new lines answer", async () => {
    let releaseB: ((b: unknown) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.includes("/accounts/bA/transactions")) return Promise.resolve(ok({ transactions: [txn("t1", "Line from A")], truncated: false, total: 1 }));
        if (url.includes("/accounts/bB/transactions")) return new Promise((resolve) => { releaseB = (b) => resolve(ok(b)); });
        if (url.includes("/api/finance/bank/accounts")) {
          return Promise.resolve(ok({ accounts: [
            { id: "bA", name: "Operating A", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 1 },
            { id: "bB", name: "Payroll B", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 0 },
          ] }));
        }
        return Promise.resolve(ok({ accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset" }] }));
      }),
    );
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating A"));
    await screen.findByText("Line from A");
    fireEvent.click(screen.getByText("Payroll B"));
    await waitFor(() => expect(releaseB).not.toBeNull());
    expect(screen.queryByText("Line from A")).toBeNull();
    expect(screen.getByText(/Loading this account's transactions/i)).toBeTruthy();
    expect(screen.queryByText(/No transactions imported yet/i)).toBeNull();
    await act(async () => releaseB!({ transactions: [], truncated: false, total: 0 }));
    await screen.findByText(/No transactions imported yet/i);
    expect(screen.queryByText(/Loading this account's transactions/i)).toBeNull();
  });
});
