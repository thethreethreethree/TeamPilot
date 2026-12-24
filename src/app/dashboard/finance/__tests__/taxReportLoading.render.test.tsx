// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";

/**
 * While the tax report is on its way the panel says so; it never says "No tax in this period" for figures that have not
 * arrived (supervisor 2026-12-24; the cross-examiner found the loading line untested).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));

import TaxPage from "../tax/page";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Tax report loading", () => {
  it("says Loading the tax report until the report answers, then the empty period", async () => {
    let answer: (v: unknown) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (String(u).includes("tax-report")) return new Promise((r) => (answer = r));
      if (String(u).includes("tax-codes")) return Promise.resolve(ok({ taxCodes: [] }));
      return Promise.resolve(ok({ accounts: [{ id: "a1" }] }));
    }));
    render(<TaxPage />);
    expect(await screen.findByText(/Loading the tax report/)).toBeTruthy();
    expect(screen.queryByText(/No tax in this period/)).toBeNull();
    await act(async () => answer(ok({ report: { rows: [] } })));
    expect(await screen.findByText(/No tax in this period/)).toBeTruthy();
    expect(screen.queryByText(/Loading the tax report/)).toBeNull();
  });

  it("a report that fails offers Try again, which reads the report again (2026-12-24)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (String(u).includes("tax-report")) return Promise.resolve(++reads === 1 ? { ok: false, status: 502, json: async () => ({}) } : ok({ report: { rows: [] } }));
      if (String(u).includes("tax-codes")) return Promise.resolve(ok({ taxCodes: [] }));
      return Promise.resolve(ok({ accounts: [{ id: "a1" }] }));
    }));
    render(<TaxPage />);
    await screen.findByText(/Couldn.t load the tax report/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No tax in this period/)).toBeTruthy();
    expect(reads).toBe(2);
  });

  it("says output tax is net of issued credit notes, as the report computes it since 0573, not that it is gross", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (String(u).includes("tax-report")) return Promise.resolve(ok({ report: { rows: [] } }));
      if (String(u).includes("tax-codes")) return Promise.resolve(ok({ taxCodes: [] }));
      return Promise.resolve(ok({ accounts: [{ id: "a1" }] }));
    }));
    render(<TaxPage />);
    expect(await screen.findByText(/Output tax is net of the tax given back by issued credit notes/)).toBeTruthy();
    expect(screen.queryByText(/gross/)).toBeNull();
  });

  it("a refused report says the server's reason after its own sentence; a bare failure adds nothing (cross-exam round 5)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (String(u).includes("tax-report")) {
        reads += 1;
        return Promise.resolve(reads === 1 ? { ok: false, status: 403, json: async () => ({ error: "You do not have access to the tax report." }) } : { ok: false, status: 502, json: async () => ({}) });
      }
      if (String(u).includes("tax-codes")) return Promise.resolve(ok({ taxCodes: [] }));
      return Promise.resolve(ok({ accounts: [{ id: "a1" }] }));
    }));
    render(<TaxPage />);
    const line = await screen.findByText(/Couldn.t load the tax report/);
    expect(line.textContent).toBe("Couldn't load the tax report: You do not have access to the tax report.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Couldn't load the tax report.");
  });
});
