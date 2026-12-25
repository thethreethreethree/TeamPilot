// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * Review round 42: a threshold save with no answer whose read failed. B4: once Try again reads the threshold, the lines
 * are read again too, since their badges follow it. D5: a Try again whose read fails again says it still did not load.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }) }));
import BudgetsPage from "../page";

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** rereadFails: how many budget reads after the save fail before one works. */
function serve(rereadFails: number) {
  const seen = { patches: 0, lineReads: 0, rereads: 0 };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (init?.method === "PATCH") {
      seen.patches += 1;
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    if (/\/api\/finance\/budgets\/b1/.test(url)) {
      seen.lineReads += 1;
      return Promise.resolve(ok({ lines: [] }));
    }
    if (url.includes("/api/finance/budgets")) {
      if (seen.patches > 0 && ++seen.rereads <= rereadFails) return Promise.resolve(ok({ error: "Server error." }, 500));
      return Promise.resolve(ok({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }], varianceAlertPct: seen.patches ? 15 : 25 }));
    }
    if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
    if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
    return Promise.resolve(ok({ runway: null }));
  }));
  return seen;
}
const FAILED = /the threshold may have been saved, and it could not be read again\. Press Try again to read it/;
async function saveLost() {
  fireEvent.click(await screen.findByText(/Plan A/));
  const input = (await screen.findByLabelText("Variance alert threshold, percent")) as HTMLInputElement;
  fireEvent.change(input, { target: { value: "15" } });
  fireEvent.blur(input);
  return screen.findByText(FAILED);
}

describe("Budgets: the threshold's Try again (review round 42)", () => {
  it("B4: a Try again that reads the threshold reads the lines again too", async () => {
    const seen = serve(1);
    render(<BudgetsPage />);
    const line = await saveLost();
    await waitFor(() => expect(seen.lineReads).toBe(2));
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/What is shown is the saved value, read again\./)).toBeTruthy();
    await waitFor(() => expect(seen.lineReads).toBe(3));
  });

  it("D5: a Try again whose read fails again says it still did not load", async () => {
    serve(5);
    render(<BudgetsPage />);
    const line = await saveLost();
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
    expect(within(screen.getByText(FAILED)).getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
