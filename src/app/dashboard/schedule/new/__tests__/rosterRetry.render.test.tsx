// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * A roster that failed to load offers Try again (2026-12-24 sweep): the line used to say reload, which threw away a
 * half-filled shift. Try again reads the staff list again and the people appear, with the form untouched.
 */

vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import ScheduleBuildPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Schedule builder: Try again on a failed roster", () => {
  it("reads the roster again and keeps the typed date", async () => {
    let rosterReads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/schedule/employees")) {
          rosterReads += 1;
          if (rosterReads === 1) return { ok: false, status: 500, json: async () => ({}) };
          return { ok: true, status: 200, json: async () => ({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] }) };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      }),
    );
    render(<ScheduleBuildPage />);
    await screen.findByText(/Couldn't load the roster/);
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Robin Shift")).toBeTruthy();
    expect(rosterReads).toBe(2);
    expect(screen.queryByText(/Couldn't load the roster/)).toBeNull();
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-12-20");
  });
});
