// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Switching budgets starts a second lines read while the first may still be in flight. A slower answer for the
 * budget the user LEFT must not land after the one they chose, or one budget's lines show under the other's
 * name (review 2026-12-14). Line reads are held until the test releases them, so the order is forced.
 */

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
// ONE toast object: the page's loaders depend on it, so a fresh object per render would reload forever.
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import BudgetsPage from "../page";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const line = (name: string) => ({
  budget_line_id: name, code: "6000", account_name: name, type: "expense", cost_center_id: null, period_index: 1,
  budget: 100, actual: 50, variance_pct: -50, is_alert: false, alert_threshold_pct: null,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Budgets — an earlier budget's late lines do not overwrite the chosen one", () => {
  it("keeps Plan B's lines when Plan A's answer arrives last", async () => {
    const held: Array<{ url: string; release: (b: unknown) => void }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (/\/api\/finance\/budgets\/b[12]/.test(url)) {
          return new Promise((resolve) => held.push({ url, release: (b) => resolve(ok(b)) }));
        }
        if (url.includes("/api/finance/budgets")) {
          return Promise.resolve(ok({ budgets: [
            { id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" },
            { id: "b2", name: "Plan B", fiscal_year: 2026, granularity: "quarter", status: "draft" },
          ] }));
        }
        if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
        if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
        return Promise.resolve(ok({ runway: null }));
      }),
    );
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await waitFor(() => expect(held.length).toBe(1));
    fireEvent.click(screen.getByText(/Plan B/));
    await waitFor(() => expect(held.length).toBe(2));
    expect(held[1]!.url).toContain("/b2");
    // While Plan B's lines are on their way, the list says so instead of claiming Plan B has none.
    expect(screen.getByText(/Loading this budget's lines/i)).toBeTruthy();
    expect(screen.queryByText(/No budget lines yet/i)).toBeNull();
    await act(async () => held[1]!.release({ lines: [line("Plan B line")] }));
    await screen.findByText("Plan B line");
    await act(async () => held[0]!.release({ lines: [line("Plan A line")] }));
    expect(screen.queryByText("Plan A line")).toBeNull();
    expect(screen.getByText("Plan B line")).toBeTruthy();
  });

  it("a failed read says so with Try again, never 'No budget lines yet', and Try again loads the lines", async () => {
    let fail = true;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (/\/api\/finance\/budgets\/b1/.test(url)) {
          return Promise.resolve(fail
            ? { ok: false, status: 500, json: async () => ({ error: "boom" }) }
            : ok({ lines: [line("Recovered line")] }));
        }
        if (url.includes("/api/finance/budgets")) {
          return Promise.resolve(ok({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }] }));
        }
        if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
        if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
        return Promise.resolve(ok({ runway: null }));
      }),
    );
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await screen.findByText(/Couldn't load this budget's lines/i);
    expect(screen.queryByText(/No budget lines yet/i)).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Recovered line");
    expect(screen.queryByText(/Couldn't load this budget's lines/i)).toBeNull();
  });

  it("a refresh after a saved line that fails keeps the lines with a lasting notice and Try again (cross-examination 2026-12-24)", async () => {
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (/\/api\/finance\/budgets\/b1/.test(url)) {
          if (init?.method === "POST") return Promise.resolve(ok({ ok: true }));
          reads += 1;
          if (reads === 2) return Promise.resolve({ ok: false, status: 502, json: async () => { throw new SyntaxError("<"); } });
          return Promise.resolve(ok({ lines: reads === 1 ? [line("Old line")] : [line("Old line"), line("New line")] }));
        }
        if (url.includes("/api/finance/budgets")) {
          return Promise.resolve(ok({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }] }));
        }
        if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
        if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
        return Promise.resolve(ok({ runway: null }));
      }),
    );
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await screen.findByText("Old line");
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a1" } });
    fireEvent.change(screen.getByLabelText("Budget amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /Save line/ }));
    expect(await screen.findByText(/The last refresh of these lines did not finish/)).toBeTruthy();
    expect(screen.getByText("Old line")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("New line");
    expect(screen.queryByText(/The last refresh of these lines did not finish/)).toBeNull();
  });

  it("a Try again on that notice that fails again says it still did not load", async () => {
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (/\/api\/finance\/budgets\/b1/.test(url)) {
          if (init?.method === "POST") return Promise.resolve(ok({ ok: true }));
          reads += 1;
          if (reads >= 2) return Promise.resolve({ ok: false, status: 502, json: async () => ({}) });
          return Promise.resolve(ok({ lines: [line("Old line")] }));
        }
        if (url.includes("/api/finance/budgets")) {
          return Promise.resolve(ok({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }] }));
        }
        if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
        if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
        return Promise.resolve(ok({ runway: null }));
      }),
    );
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await screen.findByText("Old line");
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a1" } });
    fireEvent.change(screen.getByLabelText("Budget amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /Save line/ }));
    await screen.findByText(/The last refresh of these lines did not finish/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    expect(screen.getByText("Old line")).toBeTruthy();
  });

  it("a Try again on that notice that a newer refresh overtakes does not say it still did not load (cross-exam round 5)", async () => {
    let reads = 0;
    const held: Array<(b: unknown) => void> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (/\/api\/finance\/budgets\/b1/.test(url)) {
          if (init?.method === "POST") return Promise.resolve(ok({ ok: true }));
          reads += 1;
          if (reads === 1) return Promise.resolve(ok({ lines: [line("Old line")] }));
          if (reads === 2) return Promise.resolve({ ok: false, status: 502, json: async () => ({}) });
          return new Promise((resolve) => { held.push((b) => resolve(ok(b))); });
        }
        if (url.includes("/api/finance/budgets")) {
          return Promise.resolve(ok({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }] }));
        }
        if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
        if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
        return Promise.resolve(ok({ runway: null }));
      }),
    );
    const save = () => {
      fireEvent.change(screen.getByLabelText("Account"), { target: { value: "a1" } });
      fireEvent.change(screen.getByLabelText("Budget amount"), { target: { value: "100" } });
      fireEvent.click(screen.getByRole("button", { name: /Save line/ }));
    };
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await screen.findByText("Old line");
    save();
    const notice = (await screen.findByText(/The last refresh of these lines did not finish/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held.length).toBe(1));
    save();
    await waitFor(() => expect(held.length).toBe(2));
    await act(async () => held[0]!({ lines: [line("Old line"), line("Older answer")] }));
    await new Promise((r) => setTimeout(r, 20));
    expect(notice.textContent).not.toContain("It still did not load");
    expect(screen.queryByText("Older answer")).toBeNull();
    await act(async () => held[1]!({ lines: [line("Newest line")] }));
    await screen.findByText("Newest line");
    expect(screen.queryByText(/The last refresh of these lines did not finish/)).toBeNull();
  });
});

describe("Budgets: a failed read for the budget left behind (cross-exam round 6)", () => {
  it("puts no notice over the chosen budget's lines when Plan A's read fails after Plan B's landed", async () => {
    const held: Array<{ url: string; fail: () => void; release: (b: unknown) => void }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (/\/api\/finance\/budgets\/b[12]/.test(url)) {
          return new Promise((resolve) => held.push({ url, fail: () => resolve({ ok: false, status: 500, json: async () => ({}) }), release: (b) => resolve(ok(b)) }));
        }
        if (url.includes("/api/finance/budgets")) {
          return Promise.resolve(ok({ budgets: [
            { id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" },
            { id: "b2", name: "Plan B", fiscal_year: 2026, granularity: "quarter", status: "draft" },
          ] }));
        }
        if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
        if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
        return Promise.resolve(ok({ runway: null }));
      }),
    );
    render(<BudgetsPage />);
    fireEvent.click(await screen.findByText(/Plan A/));
    await waitFor(() => expect(held.length).toBe(1));
    fireEvent.click(screen.getByText(/Plan B/));
    await waitFor(() => expect(held.length).toBe(2));
    await act(async () => held[1]!.release({ lines: [line("Plan B line")] }));
    await screen.findByText("Plan B line");
    await act(async () => held[0]!.fail());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("Plan B line")).toBeTruthy();
    expect(screen.queryByText(/The last refresh of these lines did not finish/)).toBeNull();
  });
});
