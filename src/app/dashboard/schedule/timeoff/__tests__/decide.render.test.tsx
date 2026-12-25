// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * 2026-12-24 sweep: recording a time-off decision.
 *  · Stored without its decision (207), the page said "Try again", and trying again filed the whole request a second
 *    time while the first stayed pending. The next press now records the decision on the stored request.
 *  · No answer said "Couldn't reach the server." with no re-read, so a second press could file it twice.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

// "Today" is fixed so the dates below are ahead of it: time off already ended is said differently (supervisor round 37, broken 2).
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T12:00:00")); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
    // A listed row with id "SENT" is the request the page named in its first post (sweep 2026-12-25).
    const sentId = (calls.find((c) => c.url === "/api/schedule/timeoff")?.body as { timeOffId?: string } | undefined)?.timeOffId;
    if (url.includes("/api/schedule/timeoff")) { listReads += 1; return ok({ timeOff: calls.length > 0 ? (afterWrite as { id: string }[]).map((r) => (r.id === "SENT" ? { ...r, id: sentId } : r)) : [] }); }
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

  it("no answer reads the list again and, when it is not there, says so on its own line", async () => {
    const s = serve(["drop"]);
    await evaluate();
    const before = s.listReads();
    await approve();
    expect((await screen.findByText("The server did not answer, and this request is not in Recorded time off below, so it was probably not recorded. Press Approve again anyway or Deny again anyway to record it: it sends the same request, so it is not filed twice.")).getAttribute("role")).toBe("status");
    await waitFor(() => expect(s.listReads()).toBe(before + 1));
  });

  // Round 36: after no answer, Approve stayed live for the same request, so one more press filed it twice.
  // Supervisor round 37: they then waited until a fact changed, so the same true request could never be recorded.
  it("no answer turns Approve and Deny into a deliberate again-anyway press; changing the dates brings back Approve", async () => {
    const s = serve(["drop", { status: 201, body: { id: "x" } }, { status: 201, body: { timeOffId: "t2" } }]);
    const container = await evaluate();
    await approve();
    await screen.findByText(/so it was probably not recorded/);
    expect(screen.queryByRole("button", { name: /^Approve$/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Deny again anyway" })).toBeTruthy();
    const again = screen.getByRole("button", { name: "Approve again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(s.calls.length).toBe(2));
    expect(s.calls[1]!.url).toBe("/api/schedule/timeoff");
    // The same request, by the same name, so the server cannot file it twice (sweep 2026-12-25).
    const named = (s.calls[0]!.body as { timeOffId: string }).timeOffId;
    expect(named).toMatch(/^[0-9a-f-]{36}$/);
    expect((s.calls[1]!.body as { timeOffId: string }).timeOffId).toBe(named);
    await screen.findByText(/Approved/, { selector: "div" });
    const [, last] = Array.from(container.querySelectorAll('input[type="date"]'));
    fireEvent.change(last!, { target: { value: "2026-12-30" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(3));
    expect((s.calls[2]!.body as { timeOffId: string }).timeOffId).not.toBe(named);
  });

  // Sweep 2026-12-25: the name belongs to one person, type and dates; changing the dates after a lost answer names a new request.
  it("after a lost answer, changing the dates sends a request under a new name", async () => {
    const s = serve(["drop", { status: 201, body: { timeOffId: "x" } }]);
    const container = await evaluate();
    await approve();
    await screen.findByText(/so it was probably not recorded/);
    const [, last] = Array.from(container.querySelectorAll('input[type="date"]'));
    fireEvent.change(last!, { target: { value: "2026-12-30" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(2));
    expect((s.calls[1]!.body as { timeOffId: string }).timeOffId).not.toBe((s.calls[0]!.body as { timeOffId: string }).timeOffId);
  });

  // Supervisor round 37, broken 1: the reason lived in the page's error line, which Evaluate impact cleared, leaving
  // held buttons under "safe to approve" with no reason.
  it("the reason stays on screen after Evaluate impact clears the error line", async () => {
    serve(["drop"]);
    await evaluate();
    await approve();
    await screen.findByText(/so it was probably not recorded/);
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    await screen.findByText(/No coverage impact/);
    expect(screen.getByText(/so it was probably not recorded/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve again anyway" })).toBeTruthy();
  });

  // Supervisor round 37: Recorded time off lists only time off not yet ended, so "check the list" could never work.
  it("time off that has already ended says the list cannot show it, and offers the deliberate press", async () => {
    serve(["drop"]);
    const container = await evaluate();
    const [first, last] = Array.from(container.querySelectorAll('input[type="date"]'));
    fireEvent.change(first!, { target: { value: "2026-12-01" } });
    fireEvent.change(last!, { target: { value: "2026-12-02" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    await approve();
    expect(await screen.findByText(/only lists time off that has not ended yet, so it cannot show this one/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve again anyway" })).toBeTruthy();
  });

  it("a re-read that shows the request approved says Approved", async () => {
    serve(["drop"], [{ id: "SENT", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "approved" }]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/Approved/, { selector: "div" })).toBeTruthy();
    expect(screen.queryByText(/may have been recorded/)).toBeNull();
  });

  it("a re-read that shows the request stored without its decision: the next press decides it on the events route", async () => {
    const s = serve(["drop", { status: 201, body: { id: "ev1" } }], [{ id: "SENT", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "requested" }]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/The request was recorded, but the decision was not\. Press Approve or Deny again/)).toBeTruthy();
    await approve();
    await waitFor(() => expect(s.calls.length).toBe(2));
    const named = (s.calls[0]!.body as { timeOffId: string }).timeOffId;
    expect(s.calls[1]).toEqual({ url: "/api/schedule/events", body: { type: "TIMEOFF_APPROVED", payload: { timeOffId: named } } });
  });

  // Sweep 2026-12-25: the list is searched for this request's own id, so an older identical request is not taken for it.
  it("a re-read showing only another request for the same person and dates says this one was probably not recorded", async () => {
    serve(["drop"], [{ id: "t-old", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "approved" }]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect(screen.queryByText(/Approved/, { selector: "div" })).toBeNull();
  });

  // Cross-exam round 37, D1: after a 207, a decision with no answer whose re-read shows the stored request still
  // undecided held the buttons and said to change the dates, which would file a second request.
  it("after a 207, a decision with no answer that the re-read shows undecided keeps the stored id and does not hold", async () => {
    const s = serve(
      [{ status: 207, body: { timeOffId: "t1", status: "requested" } }, "drop", { status: 201, body: { id: "ev1" } }],
      [{ id: "t1", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "requested" }],
    );
    await evaluate();
    await approve();
    await screen.findByText(/The request was recorded, but the decision was not/);
    await approve();
    expect(await screen.findByText("The decision was not recorded. Press Approve or Deny again to record it: it will not file a second request.")).toBeTruthy();
    expect(screen.queryByText(/probably not recorded/)).toBeNull();
    const button = screen.getByRole("button", { name: /^Approve$/ }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(s.calls.length).toBe(3));
    expect(s.calls[2]).toEqual({ url: "/api/schedule/events", body: { type: "TIMEOFF_APPROVED", payload: { timeOffId: "t1" } } });
  });

  // Supervisor round 27: a gateway page with no sentence can come after the request was filed.
  it("a gateway page with no sentence is read as no answer, not as a refusal", async () => {
    const s = serve([{ status: 504, body: null }]);
    await evaluate();
    const before = s.listReads();
    await approve();
    expect(await screen.findByText("The server did not answer, and this request is not in Recorded time off below, so it was probably not recorded. Press Approve again anyway or Deny again anyway to record it: it sends the same request, so it is not filed twice.")).toBeTruthy();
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
