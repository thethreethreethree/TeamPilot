// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { resetCompanyDayCache } from "@/lib/finance/useCompanyDay";

/**
 * "This month" and "This quarter" are the company's (2026-12-24): the range comes from the company day the ledger
 * uses (/api/finance/today, 0583), not the browser's clock, so a user away from the company zone reads the same
 * month the entries are dated in.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));

import StatementsPage from "../page";

const empty = {
  trial_balance: { rows: [], total_debit: 0, total_credit: 0 },
  income_statement: { revenue: [], expenses: [], total_revenue: 0, total_expenses: 0, net_income: 0 },
  balance_sheet: { assets: [], liabilities: [], equity: [], total_assets: 0, total_liabilities: 0, total_equity: 0, net_income: 0 },
};
let urls: string[] = [];

function stub(today: unknown, ok = true) {
  urls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      if (url === "/api/finance/today") return ok ? { ok: true, status: 200, json: async () => ({ today }) } : { ok: false, status: 500, json: async () => ({}) };
      if (url.includes("cash-flow")) return { ok: false, status: 500, json: async () => ({ error: "Couldn't load." }) };
      return { ok: true, status: 200, json: async () => (url.includes("/api/finance/statements") ? { statements: empty } : {}) };
    }),
  );
}

beforeEach(() => {
  resetCompanyDayCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const read = (from: string, to: string) => urls.some((u) => u.startsWith("/api/finance/statements?") && u.includes(`from=${from}`) && u.includes(`to=${to}`));

describe("Statements — the period buttons use the company day", () => {
  it("This month is the company's month", async () => {
    stub("2031-03-15");
    render(<StatementsPage />);
    await waitFor(() => expect(urls).toContain("/api/finance/today"));
    fireEvent.click(await screen.findByText("This month"));
    await waitFor(() => expect(read("2031-03-01", "2031-03-31")).toBe(true));
  });

  it("This quarter is the company's quarter", async () => {
    stub("2031-08-02");
    render(<StatementsPage />);
    await waitFor(() => expect(urls).toContain("/api/finance/today"));
    fireEvent.click(await screen.findByText("This quarter"));
    await waitFor(() => expect(read("2031-07-01", "2031-09-30")).toBe(true));
  });

  it("This year is the company's year", async () => {
    stub("2031-01-01");
    render(<StatementsPage />);
    await waitFor(() => expect(urls).toContain("/api/finance/today"));
    fireEvent.click(await screen.findByText("This year"));
    await waitFor(() => expect(read("2031-01-01", "2031-12-31")).toBe(true));
  });

  it("a failed company day read keeps the browser month", async () => {
    stub(null, false);
    render(<StatementsPage />);
    await waitFor(() => expect(urls).toContain("/api/finance/today"));
    fireEvent.click(await screen.findByText("This month"));
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    await waitFor(() => expect(read(`${d.getFullYear()}-${mm}-01`, `${d.getFullYear()}-${mm}-${last}`)).toBe(true));
  });
});
