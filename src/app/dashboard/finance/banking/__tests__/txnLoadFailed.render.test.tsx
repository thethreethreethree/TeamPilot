// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * A failed transaction read must not show "No transactions imported yet" (review 2026-12-14): that empty
 * state tells the clerk to import the statement, so a read error would invite a duplicate import.
 */

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));

import BankingPage from "../page";

function stubFetch(txnsOk: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/transactions")) {
        return txnsOk
          ? { ok: true, status: 200, json: async () => ({ transactions: [], truncated: false, total: 0 }) }
          : { ok: false, status: 500, json: async () => ({ error: "Could not load this right now." }) };
      }
      if (url.includes("/api/finance/bank/accounts")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            accounts: [{ id: "b1", name: "Operating", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 0 }],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset" }] }) };
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Banking — a failed transaction read is not an empty register", () => {
  it("read fails: says it couldn't load, not 'No transactions imported yet'", async () => {
    stubFetch(false);
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating"));
    await waitFor(() => expect(screen.getByText(/Couldn't load this account's transactions/i)).toBeTruthy());
    expect(screen.queryByText(/No transactions imported yet/i)).toBeNull();
  });

  it("read succeeds with no lines: the import prompt shows", async () => {
    stubFetch(true);
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating"));
    await waitFor(() => expect(screen.getByText(/No transactions imported yet/i)).toBeTruthy());
    expect(screen.queryByText(/Couldn't load this account's transactions/i)).toBeNull();
  });
});
