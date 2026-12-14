// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * Two side reads on the statements page must say when they fail (review 2026-12-14):
 * - the prior-period comparison no longer vanishes silently;
 * - an account drill-down no longer reads "No posted transactions." when the ledger read failed.
 */

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));

import StatementsPage from "../page";

const stmts = (rev: number) => ({
  trial_balance: { rows: [{ account_id: "a1", code: "1000", name: "Cash", debit: 100, credit: 0 }], total_debit: 100, total_credit: 100 },
  income_statement: { revenue: [], expenses: [], total_revenue: rev, total_expenses: 0, net_income: rev },
  balance_sheet: { assets: [], liabilities: [], equity: [], total_assets: 0, total_liabilities: 0, total_equity: 0, net_income: 0 },
});

function stubFetch(opts: { priorOk: boolean; glOk: boolean }) {
  let statementsCalls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      const fail = { ok: false, status: 500, json: async () => ({ error: "Couldn't load." }) };
      if (url.includes("cash-flow")) return fail;
      if (url.includes("/api/finance/gl")) return opts.glOk ? ok({ lines: [] }) : fail;
      if (url.includes("/api/finance/statements")) {
        statementsCalls += 1;
        // The first call is the current period; a later call naming the prior window is the comparison.
        const isPrior = statementsCalls > 1 && url.includes("from=") && !url.includes(new Date().getFullYear() + "-01-01");
        if (isPrior && !opts.priorOk) return fail;
        return ok({ statements: stmts(isPrior ? 50 : 100) });
      }
      return ok({});
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Statements — side reads say when they fail", () => {
  it("prior period fails: a notice says the comparison isn't shown", async () => {
    stubFetch({ priorOk: false, glOk: true });
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("This year"));
    await waitFor(() => expect(screen.getByText(/Couldn't load the prior period/i)).toBeTruthy());
    expect(screen.queryByText(/Period over period/i)).toBeNull();
  });

  it("prior period loads: the comparison shows and no notice", async () => {
    stubFetch({ priorOk: true, glOk: true });
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("This year"));
    await waitFor(() => expect(screen.getByText(/Period over period/i)).toBeTruthy());
    expect(screen.queryByText(/Couldn't load the prior period/i)).toBeNull();
  });

  it("ledger drill-down fails: says so, not 'No posted transactions.'", async () => {
    stubFetch({ priorOk: true, glOk: false });
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("Cash"));
    await waitFor(() => expect(screen.getByText(/Couldn't load this account's transactions/i)).toBeTruthy());
    expect(screen.queryByText(/No posted transactions/i)).toBeNull();
  });

  it("ledger drill-down empty: 'No posted transactions.'", async () => {
    stubFetch({ priorOk: true, glOk: true });
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("Cash"));
    await waitFor(() => expect(screen.getByText(/No posted transactions/i)).toBeTruthy());
  });

  it("the account is a button a keyboard can reach, and it says whether it is open", async () => {
    stubFetch({ priorOk: true, glOk: true });
    render(<StatementsPage />);
    const btn = await screen.findByRole("button", { name: /Cash/ });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByText(/No posted transactions/i)).toBeTruthy());
    expect(screen.getByRole("button", { name: /Cash/ }).getAttribute("aria-expanded")).toBe("true");
  });
});

describe("Statements — the figures match the period selected last", () => {
  it("'This month' answers after 'This year': the year's figures stay", async () => {
    const y = new Date().getFullYear();
    const mo = String(new Date().getMonth() + 1).padStart(2, "0");
    let releaseMonth: () => void = () => {};
    const monthGate = new Promise<void>((r) => (releaseMonth = r));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
        if (url.includes("cash-flow")) return { ok: false, status: 500, json: async () => ({ error: "x" }) };
        if (url.includes("/api/finance/statements")) {
          // The year is told apart by its end date: in January the month and the year share a start date.
          if (url.includes(`from=${y}-01-01`) && url.includes(`to=${y}-12-31`)) return ok({ statements: stmts(77777) });
          if (url.includes(`from=${y}-${mo}-01`)) {
            await monthGate;
            return ok({ statements: stmts(11111) });
          }
          return ok({ statements: stmts(5) });
        }
        return ok({});
      }),
    );
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("This month"));
    fireEvent.click(screen.getByText("This year"));
    await waitFor(() => expect(screen.getAllByText(/77,777/).length).toBeGreaterThan(0));
    releaseMonth();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getAllByText(/77,777/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/11,111/)).toBeNull();
  });
});
