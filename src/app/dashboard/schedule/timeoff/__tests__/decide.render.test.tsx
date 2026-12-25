// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * 2026-12-24 sweep: recording a time-off decision.
 *  · Stored without its decision (207), the page said "Try again", and trying again filed the whole request a second
 *    time while the first stayed pending. The next press now records the decision on the stored request.
 *  · No answer said "Couldn't reach the server." with no re-read, so a second press could file it twice.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Call = { url: string; body: unknown };
function serve(writes: Array<"drop" | { status: number; body: unknown }>, afterWrite: unknown[] = []) {
  const calls: Call[] = [];
  let n = 0;
  let listReads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] });
    if (url.includes("/api/schedule/timeoff/evaluate")) return ok({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "" }, resolutionsByShift: [], proposal: null });
    if (init?.method === "POST") {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const w = writes[Math.min(n++, writes.length - 1)]!;
      if (w === "drop") throw new TypeError("Failed to fetch");
      return { ok: w.status < 300, status: w.status, json: async () => w.body };
    }
    if (url.includes("/api/schedule/timeoff")) { listReads += 1; return ok({ timeOff: calls.length > 0 ? afterWrite : [] }); }
    return ok({});
  }));
  return { calls, listReads: () => listReads };
}
async function evaluate() {
  const { container } = render(<TimeOffPage />);
  await screen.findByRole("option", { name: "Robin Shift" });
  fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
  const [first, last] = Array.from(container.querySelectorAll('input[type="date"]'));
  fireEvent.change(first!, { target: { value: "2026-12-28" } });
  fireEvent.change(last!, { target: { value: "2026-12-29" } });
  fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
  return container;
}
const approve = async () => fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));

describe("Time off: recording a decision", () => {
  it("a request stored without its decision: the next press records the decision on it, and files nothing new", async () => {
    const { calls } = serve([
      { status: 207, body: { timeOffId: "t1", status: "requested", warning: "x" } },
      { status: 201, body: { id: "ev1" } },
    ]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/The request was recorded, but the decision was not\. Press Approve or Deny again to record it: it will not file a second request\./)).toBeTruthy();
    await approve();
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[0]!.url).toBe("/api/schedule/timeoff");
    expect(calls[1]!.url).toBe("/api/schedule/events");
    expect(calls[1]!.body).toEqual({ type: "TIMEOFF_APPROVED", payload: { timeOffId: "t1" } });
    expect(await screen.findByText(/Approved/)).toBeTruthy();
  });

  it("once the decision is recorded, the next request with the same fields is filed anew, not decided on the old one", async () => {
    // Cross-exam round 29: the 201 forgets the stored request. Without that, evaluating the same person and dates again
    // and pressing Approve sent the decision to the old request through the events route instead of filing a new one.
    const { calls } = serve([
      { status: 207, body: { timeOffId: "t1", status: "requested" } },
      { status: 201, body: { id: "ev1" } },
      { status: 201, body: { timeOffId: "t2", status: "approved" } },
    ]);
    await evaluate();
    await approve();
    await screen.findByText(/The request was recorded, but the decision was not/);
    await approve();
    await waitFor(() => expect(calls.length).toBe(2));
    fireEvent.click(await screen.findByRole("button", { name: /Evaluate impact/ }));
    await approve();
    await waitFor(() => expect(calls.length).toBe(3));
    expect(calls[2]!.url).toBe("/api/schedule/timeoff");
  });

  it("after changing the dates, a press files a new request again", async () => {
    const { calls } = serve([
      { status: 207, body: { timeOffId: "t1", status: "requested" } },
      { status: 201, body: { timeOffId: "t2", status: "approved" } },
    ]);
    const container = await evaluate();
    await approve();
    await screen.findByText(/the decision was not/);
    const [, last] = Array.from(container.querySelectorAll('input[type="date"]'));
    fireEvent.change(last!, { target: { value: "2026-12-30" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    await approve();
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls[1]!.url).toBe("/api/schedule/timeoff");
  });

  it("no answer says it may have been recorded and reads the list again", async () => {
    const s = serve(["drop"]);
    await evaluate();
    const before = s.listReads();
    await approve();
    expect(await screen.findByText("The server did not answer, so this may have been recorded. Check Recorded time off below. To record it again, change the person, type or dates.")).toBeTruthy();
    await waitFor(() => expect(s.listReads()).toBe(before + 1));
  });

  // Round 36: after no answer, Approve stayed live for the same request, so one more press filed it twice.
  it("no answer holds Approve and Deny for the same person and dates; changing the dates frees them", async () => {
    const s = serve(["drop", { status: 201, body: { timeOffId: "t2" } }]);
    const container = await evaluate();
    await approve();
    await screen.findByText(/To record it again, change the person, type or dates\./);
    expect((screen.getByRole("button", { name: /^Approve$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Deny/ }) as HTMLButtonElement).disabled).toBe(true);
    const [, last] = Array.from(container.querySelectorAll('input[type="date"]'));
    fireEvent.change(last!, { target: { value: "2026-12-30" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(2));
  });

  it("a re-read that shows the request approved says Approved", async () => {
    serve(["drop"], [{ id: "t9", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "approved" }]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/Approved/, { selector: "div" })).toBeTruthy();
    expect(screen.queryByText(/may have been recorded/)).toBeNull();
  });

  it("a re-read that shows the request stored without its decision: the next press decides it on the events route", async () => {
    const s = serve(["drop", { status: 201, body: { id: "ev1" } }], [{ id: "t9", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "requested" }]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/The request was recorded, but the decision was not\. Press Approve or Deny again/)).toBeTruthy();
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(2));
    expect(s.calls[1]).toEqual({ url: "/api/schedule/events", body: { type: "TIMEOFF_APPROVED", payload: { timeOffId: "t9" } } });
  });

  // Supervisor round 27: a gateway page with no sentence can come after the request was filed.
  it("a gateway page with no sentence is read as no answer, not as a refusal", async () => {
    const s = serve([{ status: 504, body: null }]);
    await evaluate();
    const before = s.listReads();
    await approve();
    expect(await screen.findByText("The server did not answer, so this may have been recorded. Check Recorded time off below. To record it again, change the person, type or dates.")).toBeTruthy();
    await waitFor(() => expect(s.listReads()).toBe(before + 1));
  });

  it("a server error with a sentence shows the sentence", async () => {
    serve([{ status: 500, body: { error: "Couldn't record that decision." } }]);
    await evaluate();
    await approve();
    expect(await screen.findByText("Couldn't record that decision.")).toBeTruthy();
  });

  it("a signed-out refusal says the sign-in has ended", async () => {
    serve([{ status: 401, body: { error: "Not authenticated." } }]);
    await evaluate();
    await approve();
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });
});
