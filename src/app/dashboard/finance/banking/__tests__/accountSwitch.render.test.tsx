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

  it("a refresh after auto-match that fails keeps the lines with a lasting notice, and Try again reads them", async () => {
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes("/automatch")) return Promise.resolve(ok({ matched: 1 }));
        if (url.includes("/accounts/bA/transactions")) {
          reads += 1;
          if (reads === 2) return Promise.reject(new TypeError("Failed to fetch"));
          return Promise.resolve(ok({ transactions: reads === 1 ? [txn("t1", "Line from A")] : [txn("t1", "Line from A"), txn("t2", "Second line")], truncated: false, total: 1 }));
        }
        if (url.includes("/api/finance/bank/accounts") && init?.method !== "POST") {
          return Promise.resolve(ok({ accounts: [{ id: "bA", name: "Operating A", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 1 }] }));
        }
        return Promise.resolve(ok({ accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset" }] }));
      }),
    );
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating A"));
    await screen.findByText("Line from A");
    fireEvent.click(screen.getByRole("button", { name: /Auto-match/ }));
    expect(await screen.findByText(/The last refresh of these transactions did not finish/)).toBeTruthy();
    expect(screen.getByText("Line from A")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Second line");
    expect(screen.queryByText(/The last refresh of these transactions did not finish/)).toBeNull();
  });
});

describe("Banking: an action that finishes after the clerk switched accounts (supervisor 2026-12-24)", () => {
  it("an auto-match on A that answers after B was picked does not put A's lines under B", async () => {
    let releaseMatch: (() => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes("/automatch")) return new Promise((resolve) => { releaseMatch = () => resolve(ok({ matched: 1 })); });
        if (url.includes("/accounts/bA/transactions")) return Promise.resolve(ok({ transactions: [txn("t1", "Line from A")], truncated: false, total: 1 }));
        if (url.includes("/accounts/bB/transactions")) return Promise.resolve(ok({ transactions: [txn("t9", "Line from B")], truncated: false, total: 1 }));
        if (url.includes("/api/finance/bank/accounts") && init?.method !== "POST") {
          return Promise.resolve(ok({ accounts: [
            { id: "bA", name: "Operating A", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 1 },
            { id: "bB", name: "Payroll B", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 1 },
          ] }));
        }
        return Promise.resolve(ok({ accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset" }] }));
      }),
    );
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating A"));
    await screen.findByText("Line from A");
    fireEvent.click(screen.getByRole("button", { name: /Auto-match/ }));
    await waitFor(() => expect(releaseMatch).not.toBeNull());
    fireEvent.click(screen.getByText("Payroll B"));
    await screen.findByText("Line from B");
    await act(async () => releaseMatch!());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Line from B")).toBeTruthy();
    expect(screen.queryByText("Line from A")).toBeNull();
  });
});

describe("Banking: overlapping refreshes of the same account (cross-exam 2026-12-24)", () => {
  it("an older refresh that fails after a newer one landed puts no notice over the newer lines", async () => {
    let reads = 0;
    let rejectSecond: ((e: unknown) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes("/automatch")) return Promise.resolve(ok({ matched: 1 }));
        if (url.includes("/accounts/bA/transactions")) {
          reads += 1;
          if (reads === 1) return Promise.resolve(ok({ transactions: [txn("t1", "Line from A")], truncated: false, total: 1 }));
          if (reads === 2) return new Promise((_resolve, reject) => { rejectSecond = reject; });
          return Promise.resolve(ok({ transactions: [txn("t3", "Fresh line")], truncated: false, total: 1 }));
        }
        if (url.includes("/api/finance/bank/accounts") && init?.method !== "POST") {
          return Promise.resolve(ok({ accounts: [{ id: "bA", name: "Operating A", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 1 }] }));
        }
        return Promise.resolve(ok({ accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset" }] }));
      }),
    );
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating A"));
    await screen.findByText("Line from A");
    fireEvent.click(screen.getByRole("button", { name: /Auto-match/ }));
    await waitFor(() => expect(rejectSecond).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Auto-match/ }));
    await screen.findByText("Fresh line");
    await act(async () => rejectSecond!(new TypeError("Failed to fetch")));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Fresh line")).toBeTruthy();
    expect(screen.queryByText(/The last refresh of these transactions did not finish/)).toBeNull();
  });
});

describe("Banking: a Try again that a newer refresh overtakes (cross-exam round 5)", () => {
  it("does not say it still did not load while the newer read runs, and the newer read clears the notice", async () => {
    let reads = 0;
    const held: Array<(b: unknown) => void> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes("/automatch")) return Promise.resolve(ok({ matched: 1 }));
        if (url.includes("/accounts/bA/transactions")) {
          reads += 1;
          if (reads === 1) return Promise.resolve(ok({ transactions: [txn("t1", "Line from A")], truncated: false, total: 1 }));
          if (reads === 2) return Promise.reject(new TypeError("Failed to fetch"));
          return new Promise((resolve) => { held.push((b) => resolve(ok(b))); });
        }
        if (url.includes("/api/finance/bank/accounts") && init?.method !== "POST") {
          return Promise.resolve(ok({ accounts: [{ id: "bA", name: "Operating A", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 1 }] }));
        }
        return Promise.resolve(ok({ accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset" }] }));
      }),
    );
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating A"));
    await screen.findByText("Line from A");
    fireEvent.click(screen.getByRole("button", { name: /Auto-match/ }));
    const notice = (await screen.findByText(/The last refresh of these transactions did not finish/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held.length).toBe(1));
    fireEvent.click(screen.getByRole("button", { name: /Auto-match/ }));
    await waitFor(() => expect(held.length).toBe(2));
    await act(async () => held[0]!({ transactions: [txn("t1", "Line from A"), txn("t2", "Old answer")], truncated: false, total: 2 }));
    await new Promise((r) => setTimeout(r, 20));
    expect(notice.textContent).not.toContain("It still did not load");
    expect(screen.queryByText("Old answer")).toBeNull();
    await act(async () => held[1]!({ transactions: [txn("t3", "Newest line")], truncated: false, total: 1 }));
    await screen.findByText("Newest line");
    expect(screen.queryByText(/The last refresh of these transactions did not finish/)).toBeNull();
  });
});
