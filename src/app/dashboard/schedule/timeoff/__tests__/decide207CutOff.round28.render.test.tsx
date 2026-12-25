// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 28 (low). A 207 ("request stored, decision not") whose body is cut off on the way back has no
 * timeOffId, so it falls to the refusal line "Couldn't record the decision. Try again." — but the request WAS stored
 * (207 says so), and the next press re-files the whole request: the duplicate the 207 handling exists to prevent.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
import TimeOffPage from "../page";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Time off: a 207 whose answer was cut off (cross-exam 28)", () => {
  it("does not say the decision could not be recorded as if nothing was stored", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
      if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] });
      if (url.includes("/api/schedule/timeoff/evaluate")) return ok({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "" }, resolutionsByShift: [], proposal: null });
      if (init?.method === "POST") return { ok: true, status: 207, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } };
      if (url.includes("/api/schedule/timeoff")) return ok({ timeOff: [] });
      return ok({});
    }));
    const { container } = render(<TimeOffPage />);
    await screen.findByRole("option", { name: "Robin Shift" });
    fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
    const [first, last] = Array.from(container.querySelectorAll('input[type="date"]'));
    fireEvent.change(first!, { target: { value: "2026-12-28" } });
    fireEvent.change(last!, { target: { value: "2026-12-29" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    await waitFor(() => expect(screen.queryByRole("alert") ?? screen.queryByText(/recorded|Couldn't/)).toBeTruthy());
    expect(screen.queryByText("Couldn't record the decision. Try again.")).toBeNull();
    expect(await screen.findByText(/The request was recorded, but the decision was not\. Press Approve or Deny again to record it: it will not file a second request\./)).toBeTruthy();
  });
});
