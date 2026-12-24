// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Audit 2026-12-15: a date range whose To is before its From holds no day. The tax report said "No tax in this
 * period" and the statements page drew an empty period (or "initialize finance"); both now say the range is backward.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import TaxPage from "../tax/page";
import StatementsPage from "../statements/page";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Finance date ranges that end before they start", () => {
  it("tax: says the range is backward and does not read it", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(String(u));
      if (String(u).includes("tax-report")) return ok({ report: { rows: [] } });
      if (String(u).includes("tax-codes")) return ok({ taxCodes: [] });
      return ok({ accounts: [{ id: "a1" }] });
    }));
    render(<TaxPage />);
    const year = new Date().getFullYear();
    // The page shows "Loading tax…" until its first read answers, so the range fields appear after it.
    fireEvent.change(await screen.findByLabelText("To"), { target: { value: `${year - 1}-06-30` } });
    expect(await screen.findByText(/To date is before the From date/)).toBeTruthy();
    expect(screen.queryByText(/No tax in this period/)).toBeNull();
    expect(urls.some((u) => u.includes(`to=${year - 1}-06-30`))).toBe(false);
  });

  it("statements: a backward custom range says so instead of an empty period or initialize finance", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(String(u));
      return ok({ statements: null });
    }));
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("Custom"));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-06-30" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-01-01" } });
    expect(await screen.findByText(/To date is before the From date/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/initialize finance/)).toBeNull());
    expect(urls.some((u) => u.includes("from=2026-06-30&to=2026-01-01"))).toBe(false);
  });
});
