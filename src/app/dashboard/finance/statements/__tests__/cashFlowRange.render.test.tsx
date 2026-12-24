// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { resetCompanyDayCache } from "@/lib/finance/useCompanyDay";

/**
 * The Cash Flow Statement covers the period the page shows (supervisor 2026-12-24: under "This month" it used to add
 * up every period, unlabelled). The card says what it covers from the route's own answer, so an all-time answer is
 * called "All time" even when a month was asked for.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));

import StatementsPage from "../page";

const empty = {
  trial_balance: { rows: [], total_debit: 0, total_credit: 0 },
  income_statement: { revenue: [], expenses: [], total_revenue: 0, total_expenses: 0, net_income: 0 },
  balance_sheet: { assets: [], liabilities: [], equity: [], total_assets: 0, total_liabilities: 0, total_equity: 0, net_income: 0 },
};
const sections = [
  { section: "operating", netAmount: 120 },
  { section: "investing", netAmount: 0 },
  { section: "financing", netAmount: -20 },
  { section: "unclassified", netAmount: 0 },
];

let cfUrls: string[] = [];
/** The line under the card's heading: what the cash flow figures cover. */
const covers = () => screen.getByText("Cash Flow Statement").nextElementSibling?.textContent;
function stub(answer: (url: string) => unknown) {
  cfUrls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/finance/today") return { ok: true, status: 200, json: async () => ({ today: "2031-03-15" }) };
      if (url.includes("cash-flow")) {
        cfUrls.push(url);
        return { ok: true, status: 200, json: async () => answer(url) };
      }
      return { ok: true, status: 200, json: async () => ({ statements: empty }) };
    }),
  );
}
const ranged = (url: string) => {
  const q = new URL(url, "http://x").searchParams;
  const range = q.get("from") || q.get("to") ? { from: q.get("from"), to: q.get("to") } : null;
  return { sections, netChange: 100, hasUnclassified: false, unclassifiedAmount: 0, range };
};

beforeEach(() => {
  resetCompanyDayCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Cash Flow Statement — the period", () => {
  it("opens on all time and says so", async () => {
    stub(ranged);
    render(<StatementsPage />);
    await screen.findByText("Cash Flow Statement");
    expect(covers()).toBe("All time: every posted entry");
    expect(cfUrls[0]).not.toMatch(/from=|to=/);
  });

  it("under This month asks for the company's month and says which days it covers", async () => {
    stub(ranged);
    render(<StatementsPage />);
    await screen.findByText("All time: every posted entry");
    fireEvent.click(screen.getByRole("button", { name: "This month" }));
    await waitFor(() => expect(covers()).toBe("2031-03-01 → 2031-03-31"));
    expect(cfUrls.at(-1)).toContain("from=2031-03-01");
    expect(cfUrls.at(-1)).toContain("to=2031-03-31");
  });

  it("an all-time answer to a month's question is still called all time", async () => {
    stub(() => ({ sections, netChange: 100, hasUnclassified: false, unclassifiedAmount: 0, range: null }));
    render(<StatementsPage />);
    await screen.findByText("All time: every posted entry");
    fireEvent.click(screen.getByRole("button", { name: "This month" }));
    await waitFor(() => expect(cfUrls.at(-1)).toContain("from=2031-03-01"));
    await waitFor(() => expect(screen.getByText(/Income Statement covers/)).toBeTruthy());
    await waitFor(() => expect(covers()).toBe("All time: every posted entry"));
  });

  it("the last range's card leaves while the new range's answer is on the way", async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    cfUrls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/finance/today") return { ok: true, status: 200, json: async () => ({ today: "2031-03-15" }) };
        if (url.includes("cash-flow")) {
          cfUrls.push(url);
          if (url.includes("from=")) await held;
          return { ok: true, status: 200, json: async () => ranged(url) };
        }
        return { ok: true, status: 200, json: async () => ({ statements: empty }) };
      }),
    );
    render(<StatementsPage />);
    await screen.findByText("Cash Flow Statement");
    fireEvent.click(screen.getByRole("button", { name: "This month" }));
    await waitFor(() => expect(screen.getByText(/Income Statement covers/)).toBeTruthy());
    expect(screen.queryByText("Cash Flow Statement")).toBeNull();
    release();
    await waitFor(() => expect(covers()).toBe("2031-03-01 → 2031-03-31"));
  });
});
