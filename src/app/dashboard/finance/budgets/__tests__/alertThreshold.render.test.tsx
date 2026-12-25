// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * Review 2026-12-15: the variance threshold field read its value once, from the first budget line, before the lines
 * had loaded — so a company at 25% saw 10% and a blur saved 10% over it. An empty field saved 0% (every line
 * flagged) and a failed save said nothing. Pinned: the stored value shows; empty and failed saves revert and say so.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import BudgetsPage from "../page";

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(patchStatus: number | "drop" = 200, rereadFails = false) {
  const patches: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "PATCH") {
      patches.push(JSON.parse(init.body ?? "{}"));
      if (patchStatus === "drop") return Promise.reject(new TypeError("Failed to fetch"));
      return Promise.resolve(ok(patchStatus < 400 ? { ok: true } : { error: "No permission." }, patchStatus));
    }
    // Lines never arrive: the field must not depend on them.
    if (/\/api\/finance\/budgets\/b1/.test(url)) return new Promise(() => {});
    if (url.includes("/api/finance/budgets")) {
      if (rereadFails && patches.length > 0) return Promise.resolve(ok({ error: "Server error." }, 500));
      return Promise.resolve(ok({ budgets: [{ id: "b1", name: "Plan A", fiscal_year: 2026, granularity: "quarter", status: "draft" }], varianceAlertPct: 25 }));
    }
    if (url.includes("/api/finance/accounts")) return Promise.resolve(ok({ accounts: [{ id: "a1", code: "6000", name: "Rent", type: "expense" }] }));
    if (url.includes("/api/finance/dimensions")) return Promise.resolve(ok({ costCenters: [] }));
    return Promise.resolve(ok({ runway: null }));
  }));
  return patches;
}

async function field() {
  fireEvent.click(await screen.findByText(/Plan A/));
  return (await screen.findByLabelText("Variance alert threshold, percent")) as HTMLInputElement;
}

describe("Budgets — variance alert threshold", () => {
  it("shows the stored threshold before any line loads, and a blur without a change saves nothing", async () => {
    const patches = serve();
    render(<BudgetsPage />);
    const input = await field();
    expect(input.value).toBe("25");
    fireEvent.blur(input);
    expect(patches).toEqual([]);
  });
  it("an emptied field is not 0%: it reverts and says so", async () => {
    const patches = serve();
    render(<BudgetsPage />);
    const input = await field();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect((await screen.findByRole("alert")).textContent).toMatch(/0 to 100/);
    expect(input.value).toBe("25");
    expect(patches).toEqual([]);
  });
  it("a refused save says so and keeps the stored value", async () => {
    const patches = serve(403);
    render(<BudgetsPage />);
    const input = await field();
    fireEvent.change(input, { target: { value: "15" } });
    fireEvent.blur(input);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't save the threshold.*still 25%/);
    expect(patches).toEqual([{ varianceAlertPct: 15 }]);
    await waitFor(() => expect(input.value).toBe("25"));
  });
  it("a valid change is saved and kept", async () => {
    const patches = serve();
    render(<BudgetsPage />);
    const input = await field();
    fireEvent.change(input, { target: { value: "15" } });
    fireEvent.blur(input);
    await waitFor(() => expect(patches).toEqual([{ varianceAlertPct: 15 }]));
    expect(input.value).toBe("15");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // Supervisor round 35: a save with no answer said "What is shown is the saved value, read again" even when that
  // read failed and the value on screen was from before.
  it("no answer, read again: says the value shown is the saved one", async () => {
    serve("drop");
    render(<BudgetsPage />);
    const input = await field();
    fireEvent.change(input, { target: { value: "15" } });
    fireEvent.blur(input);
    expect((await screen.findByText(/threshold may have been saved\. What is shown is the saved value, read again/))).toBeTruthy();
  });
  it("no answer, and the read fails: never calls the value shown the saved one", async () => {
    serve("drop", true);
    render(<BudgetsPage />);
    const input = await field();
    fireEvent.change(input, { target: { value: "15" } });
    fireEvent.blur(input);
    expect((await screen.findByText(/threshold may have been saved, and it could not be read again/))).toBeTruthy();
    expect(screen.queryByText(/What is shown is the saved value/)).toBeNull();
  });
});
