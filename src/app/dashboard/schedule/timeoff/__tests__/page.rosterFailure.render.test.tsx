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

  it("a last day before the first day is flagged and Evaluate stays off", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) =>
      String(u).startsWith("/api/schedule/employees")
        ? new Response(JSON.stringify({ employees: [{ id: "e1", name: "Dana Cruz", status: "active" }] }))
        : new Response(JSON.stringify({ timeOff: [] })),
    ));
    const { container } = render(<TimeOffPage />);
    await screen.findByRole("option", { name: "Dana Cruz" });
    fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
    const [first, last] = Array.from(container.querySelectorAll('input[type="date"]')) as HTMLInputElement[];
    fireEvent.change(first!, { target: { value: "2026-08-22" } });
    fireEvent.change(last!, { target: { value: "2026-08-21" } });
    expect(screen.getByText(/last day off can.t be before the first day/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Evaluate impact/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(last!, { target: { value: "2026-08-23" } });
    expect(screen.queryByText(/last day off can.t be before the first day/)).toBeNull();
    expect((screen.getByRole("button", { name: /Evaluate impact/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});
