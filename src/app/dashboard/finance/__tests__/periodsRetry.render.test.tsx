// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Periods that failed to load offer Try again (2026-12-24). While it reads, the button says Trying…; a second failure
 * says it still did not load, so it is announced; a read that lands shows the periods (cross-exam 2026-12-24).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toast = { success: vi.fn(), error: vi.fn(), warn: vi.fn() };
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));

import PeriodsPage from "../periods/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fail = () => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "boom" }) });
const periods = () => Promise.resolve({ ok: true, status: 200, json: async () => ({ periods: [{ id: "p1", name: "March 2031", start_date: "2031-03-01", end_date: "2031-03-31", status: "open" }] }) });

describe("Periods: Try again", () => {
  it("fails again and says so, then lands and lists the period", async () => {
    let reads = 0;
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (!url.includes("/api/finance/periods")) return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      reads += 1;
      if (reads === 2) return new Promise((resolve) => { release = () => resolve(fail()); });
      return reads === 1 ? fail() : periods();
    }));
    render(<PeriodsPage />);
    // The route's own sentence is the reason on the first load too (supervisor round 7, 2026-12-24).
    await screen.findByText(/Couldn.t load periods: boom\./);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((screen.getByRole("button", { name: "Trying…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => release!());
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("March 2031")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load periods/)).toBeNull();
  });
  it("a refusal, then a dropped connection: the line no longer gives the refusal as the reason (supervisor round 9)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (!url.includes("/api/finance/periods")) return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      reads += 1;
      if (reads === 1) return Promise.resolve({ ok: false, status: 403, json: async () => ({ error: "You do not have access to this." }) });
      return Promise.reject(new TypeError("Failed to fetch"));
    }));
    render(<PeriodsPage />);
    await screen.findByText(/Couldn.t load periods: You do not have access to this\./);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(screen.queryByText(/You do not have access/)).toBeNull();
    expect(screen.getByText(/Couldn.t load periods\./)).toBeTruthy();
  });
});
