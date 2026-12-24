// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** A refused lines read says the route's own sentence, not only that it did not finish (supervisor round 6). */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
import BudgetsPage from "../page";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const refused = { ok: false, status: 403, json: async () => ({ error: "You do not have access to this." }) };
const line = (name: string) => ({
  budget_line_id: name, code: "6000", account_name: name, type: "expense", cost_center_id: null, period_index: 1,
  budget: 100, actual: 50, variance_pct: -50, is_alert: false, alert_threshold_pct: null,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(answer: (read: number) => unknown) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (/\/api\/finance\/budgets\/b1/.test(url)) {
      if (init?.method === "POST") return Promise.resolve(ok({ ok: true }));
      return Promise.resolve(answer(++reads));
    }
    if (url.includes("/api/finance/budgets")) return Promise.resolve(ok({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }] }));
    if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
    if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
    return Promise.resolve(ok({ runway: null }));
  }));
}

describe("Budgets: a refused read says why", () => {
  it("a refused refresh keeps the lines and says the route's sentence; a good retry clears it", async () => {
    serve((n) => (n === 2 ? refused : ok({ lines: n === 1 ? [line("Old line")] : [line("Old line"), line("New line")] })));
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await screen.findByText("Old line");
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a1" } });
    fireEvent.change(screen.getByLabelText("Budget amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /Save line/ }));
    const notice = await screen.findByText(/You do not have access to this\. What is shown is from the last load/);
    expect(notice.textContent).not.toContain("did not finish");
    expect(screen.getByText("Old line")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("New line");
    expect(screen.queryByText(/You do not have access/)).toBeNull();
  });
  it("a refused first read says the sentence in its line; a bare failure after it does not repeat the old sentence", async () => {
    serve((n) => (n === 1 ? refused : { ok: false, status: 502, json: async () => { throw new SyntaxError("<"); } }));
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    expect(await screen.findByText(/Couldn't load this budget's lines: You do not have access to this\. Add targets once/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Couldn't load this budget's lines\. Add targets once/)).toBeTruthy();
    expect(screen.queryByText(/You do not have access/)).toBeNull();
  });
});
