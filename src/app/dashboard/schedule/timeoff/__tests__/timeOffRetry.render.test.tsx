// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** 2026-12-24 sweep: the recorded time off line said to reload, which threw away a half-filled request. */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Time off: Try again on the recorded list", () => {
  it("reads the list again and shows it", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/api/schedule/employees")) return { ok: true, status: 200, json: async () => ({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] }) };
      if (url.includes("/api/schedule/timeoff")) {
        reads += 1;
        if (reads === 1) return { ok: false, status: 500, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ timeOff: [{ id: "t1", employeeId: "e1", employeeName: "Robin Shift", startDate: "2026-12-28", endDate: "2026-12-30", status: "approved", reason: null }] }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    }));
    render(<TimeOffPage />);
    await screen.findByText(/Recorded time off couldn.t be loaded/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recorded time off")).toBeTruthy();
    expect(reads).toBe(2);
    expect(screen.queryByText(/Recorded time off couldn.t be loaded/)).toBeNull();
  });
});
