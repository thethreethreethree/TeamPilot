// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Time off (audit 2026-12-15): when the staff list fails to load, the page says so with a retry, instead of an
 * empty "Select staff…" picker that reads as a team with no staff.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Time off staff picker", () => {
  it("a failed staff read is announced and Retry fills the picker", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).startsWith("/api/schedule/employees")) {
        return fail
          ? new Response("{}", { status: 500 })
          : new Response(JSON.stringify({ employees: [{ id: "e1", name: "Dana Cruz", status: "active" }] }));
      }
      return new Response(JSON.stringify({ timeOff: [] }));
    }));
    render(<TimeOffPage />);
    expect(await screen.findByText(/staff list couldn.t be loaded/)).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("option", { name: "Dana Cruz" })).toBeTruthy();
    expect(screen.queryByText(/staff list couldn.t be loaded/)).toBeNull();
  });
});
