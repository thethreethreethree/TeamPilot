// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A 207 ("request stored, decision not") whose answer was cut off names no request. It said to check the list while
 * Approve stayed live, so one more press filed the request twice. Now the list is read and settled: shown, it is counted
 * as recorded and the next press decides it; a read that worked and shows nothing offers the deliberate press; a failed
 * read holds both buttons behind Try again.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T12:00:00")); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const STORED = { id: "t5", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "requested" };
const CUT = { status: 207, cutOff: true } as const;

function serve(writes: Array<"drop" | typeof CUT | { status: number; body: unknown }>, lists: Array<"fail" | unknown[]>) {
  const calls: Array<{ url: string; body: unknown }> = [];
  let n = 0;
  let r = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] });
    if (url.includes("/api/schedule/timeoff/evaluate")) return ok({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "" }, resolutionsByShift: [], proposal: null });
    if (init?.method === "POST") {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const w = writes[Math.min(n++, writes.length - 1)]!;
      if (w === "drop") throw new TypeError("Failed to fetch");
      if ("cutOff" in w) return { ok: true, status: 207, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); } };
      return { ok: w.status < 300, status: w.status, json: async () => w.body };
    }
    if (url.includes("/api/schedule/timeoff")) {
      const l = lists[Math.min(r++, lists.length - 1)]!;
      if (l === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) };
      return ok({ timeOff: l, today: "2026-12-25" });
    }
    return ok({});
  }));
  return { calls };
}
async function evaluate() {
  const { container } = render(<TimeOffPage />);
  await screen.findByRole("option", { name: "Robin Shift" });
  fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
  const [a, b] = Array.from(container.querySelectorAll('input[type="date"]'));
  fireEvent.change(a!, { target: { value: "2026-12-28" } });
  fireEvent.change(b!, { target: { value: "2026-12-29" } });
  fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
}
const approve = async () => fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));

describe("Time off: a 207 whose answer was cut off", () => {
  it("the list shows the stored request: counted as recorded, and the next press decides it without filing again", async () => {
    const s = serve([CUT, { status: 201, body: { id: "ev1" } }], [[], [STORED]]);
    await evaluate();
    await approve();
    expect(await screen.findByText("The request was recorded, but the decision was not. Press Approve or Deny again to record it: it will not file a second request.")).toBeTruthy();
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(2));
    expect(s.calls[1]).toEqual({ url: "/api/schedule/events", body: { type: "TIMEOFF_APPROVED", payload: { timeOffId: "t5" } } });
  });

  it("a read that worked and does not show it offers the deliberate press, with the server's own words", async () => {
    serve([CUT], [[], []]);
    await evaluate();
    await approve();
    const line = await screen.findByText(/^The server said the request was recorded, but the decision was not, and the answer was cut off\. Recorded time off below does not show it/);
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", { name: /^Approve$/ })).toBeNull();
    expect((screen.getByRole("button", { name: "Approve again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a failed read keeps Approve and Deny off; Try again reads, and a stored request is then decided on the events route", async () => {
    const s = serve([CUT, { status: 201, body: { id: "ev1" } }], [[], "fail", [STORED]]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/answer was cut off\. Recorded time off could not be read again, so Approve and Deny wait/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect((screen.getByRole("button", { name: /^Approve$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Deny$/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]!);
    expect(await screen.findByText(/^The request was recorded, but the decision was not\. Press Approve or Deny again/)).toBeTruthy();
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(2));
    expect(s.calls[1]!.url).toBe("/api/schedule/events");
  });

  it("an earlier held line goes when the request is shown recorded", async () => {
    serve(["drop", CUT], [[], [], [STORED]]);
    await evaluate();
    await approve();
    await screen.findByText(/so it was probably not recorded/);
    fireEvent.click(screen.getByRole("button", { name: "Approve again anyway" }));
    expect(await screen.findByText(/^The request was recorded, but the decision was not\. Press Approve or Deny again/)).toBeTruthy();
    expect(screen.queryByText(/probably not recorded/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Approve$/ })).toBeTruthy();
  });
});
