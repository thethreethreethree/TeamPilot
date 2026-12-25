// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** 2026-12-24 sweep: a cover for a shift deleted since the plan said "Try again", which could never work. */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function serve(assign: { status: number; body: unknown }) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/schedule/employees")) return { ok: true, status: 200, json: async () => ({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] }) };
    if (url.includes("/api/schedule/timeoff/evaluate")) return { ok: true, status: 200, json: async () => ({ verdict: { approvable: true, autoApprovable: false, violations: [], reason: "One shift goes short." }, resolutionsByShift: [{ shiftId: "s1", candidates: [{ employeeId: "e2", name: "Sam Cover", currentHours: 20 }] }], proposal: null }) };
    if (url.includes("/api/schedule/timeoff")) return { ok: true, status: 200, json: async () => ({ timeOff: [] }) };
    if (url.includes("/api/schedule/events") && init?.method === "POST") return { ok: assign.status < 300, status: assign.status, json: async () => assign.body };
    return { ok: true, status: 200, json: async () => ({}) };
  }));
}
async function planAndCover() {
  const { container } = render(<TimeOffPage />);
  await screen.findByRole("option", { name: "Robin Shift" });
  fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
  const [first, last] = Array.from(container.querySelectorAll('input[type="date"]'));
  fireEvent.change(first!, { target: { value: "2026-12-28" } });
  fireEvent.change(last!, { target: { value: "2026-12-29" } });
  fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Sam Cover/ }));
}

describe("Time off: covering a shift that no longer exists", () => {
  it("says the shift is gone and to evaluate again, not to try again", async () => {
    serve({ status: 409, body: { error: "That shift no longer exists. The schedule changed since this page loaded.", gone: true } });
    await planAndCover();
    expect((await screen.findByText(/no longer exists/)).textContent).toBe("That shift no longer exists, so Sam Cover was not assigned. Press Evaluate impact again for an up-to-date plan.");
  });

  it("another refusal still says Try again", async () => {
    serve({ status: 422, body: { error: "Over hours." } });
    await planAndCover();
    expect(await screen.findByText("Couldn't assign Sam Cover to cover. Try again.")).toBeTruthy();
  });
});
