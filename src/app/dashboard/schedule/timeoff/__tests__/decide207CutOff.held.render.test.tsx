// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A 207 ("request stored, decision not") whose answer was cut off names no request. It said to check the list while
 * Approve stayed live, so one more press filed the request twice; then (sweep 2026-12-25) on time off already
 * ended it offered "Approve again anyway", which posted the whole request again although a 207 means it WAS stored.
 * The page now names the request before sending it (sweep 2026-12-25), so a cut-off 207 is known by that name: the next
 * press decides it on the events route, never "again anyway", whatever the list shows.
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
  it("the next press decides the request by the name the page gave it, without reading the list for it or filing again", async () => {
    const s = serve([CUT, { status: 201, body: { id: "ev1" } }], [[], []]);
    await evaluate();
    await approve();
    expect(await screen.findByText("The request was recorded, but the decision was not. Press Approve or Deny again to record it: it will not file a second request.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(2));
    const named = (s.calls[0]!.body as { timeOffId: string }).timeOffId;
    expect(named).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.calls[1]).toEqual({ url: "/api/schedule/events", body: { type: "TIMEOFF_APPROVED", payload: { timeOffId: named } } });
  });

  it("time off already ended: still decided on the events route, never 'again anyway' (sweep 2026-12-25)", async () => {
    const s = serve([CUT, { status: 201, body: { id: "ev1" } }], [[]]);
    render(<TimeOffPage />);
    await screen.findByRole("option", { name: "Robin Shift" });
    fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
    const [a, b] = Array.from(document.querySelectorAll('input[type="date"]'));
    fireEvent.change(a!, { target: { value: "2026-12-01" } });
    fireEvent.change(b!, { target: { value: "2026-12-02" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    await approve();
    expect(await screen.findByText(/^The request was recorded, but the decision was not\. Press Approve or Deny again/)).toBeTruthy();
    expect(screen.queryByText(/only if you are sure/)).toBeNull();
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Deny$/ }));
    await waitFor(() => expect(s.calls.length).toBe(2));
    expect(s.calls[1]!.url).toBe("/api/schedule/events");
    expect(s.calls.filter((c) => c.url === "/api/schedule/timeoff")).toHaveLength(1);
  });

  it("an earlier held line goes when a cut-off 207 answers the again-anyway press", async () => {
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
