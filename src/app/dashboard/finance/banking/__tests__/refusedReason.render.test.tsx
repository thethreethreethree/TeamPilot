// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** A refused transactions read says the route's own sentence, not only that it did not finish (supervisor round 6). */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
import BankingPage from "../page";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const refused = { ok: false, status: 403, json: async () => ({ error: "You do not have access to this." }) };
const txn = (id: string, description: string) => ({ id, txn_date: "2026-12-01", amount: 10, description, status: "unmatched" });
const ACCOUNTS = { accounts: [{ id: "bA", name: "Operating A", institution: null, mask: null, gl_account_id: "g1", gl_balance: 0, unmatched_count: 1 }] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(answer: (read: number) => unknown) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url.includes("/automatch")) return Promise.resolve(ok({ matched: 1 }));
    if (url.includes("/accounts/bA/transactions")) return Promise.resolve(answer(++reads));
    if (url.includes("/api/finance/bank/accounts") && init?.method !== "POST") return Promise.resolve(ok(ACCOUNTS));
    return Promise.resolve(ok({ accounts: [{ id: "g1", code: "1000", name: "Cash", type: "asset" }] }));
  }));
}

describe("Banking: a refused read says why", () => {
  it("a refused refresh keeps the lines and says the route's sentence; a good retry clears it", async () => {
    serve((n) => (n === 2 ? refused : ok({ transactions: n === 1 ? [txn("t1", "Line from A")] : [txn("t1", "Line from A"), txn("t2", "Second line")], truncated: false, total: 1 })));
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating A"));
    await screen.findByText("Line from A");
    fireEvent.click(screen.getByRole("button", { name: /Auto-match/ }));
    const notice = await screen.findByText(/You do not have access to this\. What is shown is from the last load/);
    expect(notice.textContent).not.toContain("did not finish");
    expect(screen.getByText("Line from A")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Second line");
    expect(screen.queryByText(/You do not have access/)).toBeNull();
  });
  it("a refused first read says the sentence in its line; a bare failure after it does not repeat the old sentence", async () => {
    serve((n) => (n === 1 ? refused : Promise.reject(new TypeError("Failed to fetch"))));
    render(<BankingPage />);
    fireEvent.click(await screen.findByText("Operating A"));
    expect(await screen.findByText(/Couldn't load this account's transactions: You do not have access to this\. Import a statement once/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Couldn't load this account's transactions\. Import a statement once/)).toBeTruthy();
    expect(screen.queryByText(/You do not have access/)).toBeNull();
  });
});
