// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

/** A failed periods read is a load failure, not "No open period" (review 2026-12-14). */

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }) }));

import PayrollPage from "../page";

function stubFetch(periodsOk: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("/api/finance/periods")) {
        return periodsOk
          ? { ok: true, status: 200, json: async () => ({ periods: [] }) }
          : { ok: false, status: 500, json: async () => ({ error: "Couldn't load periods" }) };
      }
      return { ok: true, status: 200, json: async () => ({ runs: [] }) };
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Payroll — a failed periods read is said", () => {
  it("periods fail: the page says it could not load", async () => {
    stubFetch(false);
    render(<PayrollPage />);
    await waitFor(() => expect(screen.getByText(/Could not load payroll/i)).toBeTruthy());
  });
  it("periods load: no load error", async () => {
    stubFetch(true);
    render(<PayrollPage />);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(/Could not load payroll/i)).toBeNull();
  });
});
