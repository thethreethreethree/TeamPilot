// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { resetCompanyDayCache } from "@/lib/finance/useCompanyDay";

/**
 * The cash-flow read goes through getJson (cross-exam round 7, CLAUDE.md §2.2): a signed-out read says to sign in
 * again instead of "Not authenticated.", and a Try again a newer read replaced goes back to idle.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
import StatementsPage from "../page";

const empty = {
  trial_balance: { rows: [], total_debit: 0, total_credit: 0 },
  income_statement: { revenue: [], expenses: [], total_revenue: 0, total_expenses: 0, net_income: 0 },
  balance_sheet: { assets: [], liabilities: [], equity: [], total_assets: 0, total_liabilities: 0, total_equity: 0, net_income: 0 },
};
type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
function stub(cash: (read: number) => Answer | Promise<Answer>) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/finance/today") return { ok: true, status: 200, json: async () => ({ today: "2031-03-15" }) };
    if (url.includes("cash-flow")) return cash(++reads);
    return { ok: true, status: 200, json: async () => (url.includes("/api/finance/statements") ? { statements: empty } : {}) };
  }));
}
const failed = (status: number, body: unknown): Answer => ({ ok: false, status, json: async () => body });

beforeEach(() => resetCompanyDayCache());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Statements: the cash-flow read through getJson", () => {
  it("a signed-out read says to sign in again; a refused one says the route's sentence", async () => {
    stub((n) => (n === 1 ? failed(403, { error: "You do not have access to this." }) : failed(401, { error: "Not authenticated." })));
    render(<StatementsPage />);
    expect(await screen.findByText(/Couldn.t load the cash-flow statement: You do not have access to this\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Couldn.t load the cash-flow statement: Your sign-in has ended\. Sign in again\./)).toBeTruthy();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
    // Signed out, the line offers Sign in, not a Try again that cannot work (supervisor round 7, 2026-12-24).
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });
  it("a Try again that a newer read replaced goes back to Try again, not that it still did not load", async () => {
    let release: () => void = () => {};
    stub(async (n) => {
      if (n === 2) {
        await new Promise<void>((r) => { release = r; });
        return failed(502, {});
      }
      return failed(502, {});
    });
    render(<StatementsPage />);
    await screen.findByText(/Couldn.t load the cash-flow statement/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Trying/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "This month" }));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes("cash-flow")).length).toBe(3));
    release();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/It still did not load/)).toBeNull();
  });
  const statement = { sections: [], range: null, netChange: 0, hasUnclassified: false, unclassifiedAmount: 0 };
  const okAnswer = (): Answer => ({ ok: true, status: 200, json: async () => statement });

  it("a failure with no sentence of its own says only that it could not load, never a status line", async () => {
    stub(() => failed(502, {}));
    render(<StatementsPage />);
    const line = await screen.findByText(/Couldn.t load the cash-flow statement/);
    expect(line.textContent).not.toMatch(/answered|502|sections/);
  });

  it("an older Try again that fails after a newer read landed leaves the newer statement on screen", async () => {
    let release: () => void = () => {};
    stub(async (n) => {
      if (n === 2) {
        await new Promise<void>((r) => { release = r; });
        return failed(502, {});
      }
      return n === 1 ? failed(502, {}) : okAnswer();
    });
    render(<StatementsPage />);
    await screen.findByText(/Couldn.t load the cash-flow statement/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    fireEvent.click(screen.getByRole("button", { name: "This month" }));
    expect(await screen.findByText("Cash Flow Statement")).toBeTruthy();
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Cash Flow Statement")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the cash-flow statement/)).toBeNull();
  });

  it("an older Try again that lands after a newer read failed does not cover the failure with old figures", async () => {
    let release: () => void = () => {};
    stub(async (n) => {
      if (n === 2) {
        await new Promise<void>((r) => { release = r; });
        return okAnswer();
      }
      return failed(502, {});
    });
    render(<StatementsPage />);
    await screen.findByText(/Couldn.t load the cash-flow statement/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    fireEvent.click(screen.getByRole("button", { name: "This month" }));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes("cash-flow")).length).toBe(3));
    expect(await screen.findByText(/Couldn.t load the cash-flow statement/)).toBeTruthy();
    release();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Cash Flow Statement")).toBeNull();
    expect(screen.getByText(/Couldn.t load the cash-flow statement/)).toBeTruthy();
  });
});
