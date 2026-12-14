// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

/**
 * A conflict check that could not run is not "no conflicts" (review 2026-12-14): the manager is told the check didn't
 * run, instead of seeing no warning for people nobody checked.
 */

vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import ScheduleBuildPage from "../page";

function stubFetch(evaluate: "fail" | "clear") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
      if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] });
      if (url.includes("/assign/evaluate")) {
        return evaluate === "fail" ? { ok: false, status: 500, json: async () => ({}) } : ok({ impacts: [{ employeeId: "e1", violations: [] }] });
      }
      return ok({});
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function fillShift() {
  fireEvent.click(await screen.findByText("Robin Shift"));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-20" } });
  fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
  fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
}

describe("Schedule builder — a failed conflict check is said", () => {
  it("check fails: says it couldn't check", async () => {
    stubFetch("fail");
    render(<ScheduleBuildPage />);
    await fillShift();
    await waitFor(() => expect(screen.getByText(/Couldn't check these people for conflicts/i)).toBeTruthy(), { timeout: 2000 });
  });
  it("check finds none: no notice and no warning", async () => {
    stubFetch("clear");
    render(<ScheduleBuildPage />);
    await fillShift();
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.queryByText(/Couldn't check these people/i)).toBeNull();
    expect(screen.queryByText(/Conflicts \(you can still create/i)).toBeNull();
  });
});
