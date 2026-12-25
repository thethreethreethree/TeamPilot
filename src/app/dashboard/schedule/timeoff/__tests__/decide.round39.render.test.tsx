// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Cross-exam round 39 on recording a time-off decision with no answer.
 *  · D2: the list failed on first load, the press landed, and the re-read shows it approved. It said "probably not
 *    recorded" with Approve again anyway live.
 *  · D5: "already ended" was judged by the browser's date, not the company's day the list is filtered by.
 *  · D6: after a failed re-read, "again anyway" was offered; now the buttons wait and Try again reads in place.
 *  · Survivor 8: a 207 after a held again-anyway press clears the held line.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T12:00:00")); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const ROW = { id: "SENT", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "approved" };

type Opts = {
  writes: Array<"drop" | { status: number; body: unknown }>;
  /** List reads in order: "fail" or the rows. The last one repeats. */
  lists: Array<"fail" | unknown[]>;
  today?: string;
};
function serve(o: Opts) {
  const calls: Array<{ url: string; body: unknown }> = [];
  let n = 0;
  let r = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] });
    if (url.includes("/api/schedule/timeoff/evaluate")) return ok({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "" }, resolutionsByShift: [], proposal: null });
    if (init?.method === "POST") {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const w = o.writes[Math.min(n++, o.writes.length - 1)]!;
      if (w === "drop") throw new TypeError("Failed to fetch");
      return { ok: w.status < 300, status: w.status, json: async () => w.body };
    }
    if (url.includes("/api/schedule/timeoff")) {
      const l = o.lists[Math.min(r++, o.lists.length - 1)]!;
      if (l === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) };
      // A listed row with id "SENT" is the request the page named in its first post (sweep 2026-12-25).
      const sentId = (calls.find((c) => c.url === "/api/schedule/timeoff")?.body as { timeOffId?: string } | undefined)?.timeOffId;
      const rows = (l as { id: string }[]).map((x) => (x.id === "SENT" ? { ...x, id: sentId } : x));
      return ok(o.today ? { timeOff: rows, today: o.today } : { timeOff: rows });
    }
    return ok({});
  }));
  return { calls };
}
async function evaluate(first = "2026-12-28", last = "2026-12-29") {
  const { container } = render(<TimeOffPage />);
  await screen.findByRole("option", { name: "Robin Shift" });
  fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
  const [a, b] = Array.from(container.querySelectorAll('input[type="date"]'));
  fireEvent.change(a!, { target: { value: first } });
  fireEvent.change(b!, { target: { value: last } });
  fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
  return container;
}
const approve = async () => fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));

describe("Time off, cross-exam round 39", () => {
  // D2 is closed by the request's own name (sweep 2026-12-25): the list never loaded, and the re-read shows this request
  // approved, so it says Approved; it shows only an older identical request, so this one was probably not recorded.
  it("D2: list never loaded, the re-read shows this request approved: says Approved", async () => {
    serve({ writes: ["drop"], lists: ["fail", [ROW]] });
    await evaluate();
    await screen.findByText(/Recorded time off couldn't be loaded/);
    await approve();
    expect(await screen.findByText(/Approved/, { selector: "div" })).toBeTruthy();
    expect(screen.queryByText(/probably not recorded/)).toBeNull();
  });

  it("D2: list never loaded, the re-read shows only an older identical request: this one was probably not recorded", async () => {
    serve({ writes: ["drop"], lists: ["fail", [{ ...ROW, id: "t-old" }]] });
    await evaluate();
    await screen.findByText(/Recorded time off couldn't be loaded/);
    await approve();
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect(screen.queryByText(/Approved/, { selector: "div" })).toBeNull();
  });

  it("D2: list never loaded, the re-read shows nothing matching: offers again anyway normally", async () => {
    serve({ writes: ["drop"], lists: ["fail", []] });
    await evaluate();
    await approve();
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Approve again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("D5: 'ended' is judged by the company's day from the list, not the browser's date", async () => {
    // The browser says 2026-12-25; the company is still on 2026-12-24, so time off ending 2026-12-24 is current, and the
    // list (which showed nothing) can be trusted.
    serve({ writes: ["drop"], lists: [[]], today: "2026-12-24" });
    await evaluate("2026-12-24", "2026-12-24");
    await approve();
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect(screen.queryByText(/cannot show this one/)).toBeNull();
  });

  it("D5: a company a day ahead of the browser calls time off ending on the browser's today already ended", async () => {
    serve({ writes: ["drop"], lists: [[]], today: "2026-12-26" });
    await evaluate("2026-12-25", "2026-12-25");
    await approve();
    expect(await screen.findByText(/only lists time off that has not ended yet, so it cannot show this one/)).toBeTruthy();
  });

  it("D6: a failed re-read keeps Approve and Deny off, and Try again reads again in place", async () => {
    const s = serve({ writes: ["drop"], lists: [[], "fail", [ROW]] });
    await evaluate();
    await approve();
    expect(await screen.findByText(/could not be read again\. Approve and Deny wait until Try again reads it, so this screen can say whether it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect((screen.getByRole("button", { name: /^Approve$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Deny$/ }) as HTMLButtonElement).disabled).toBe(true);
    const tries = screen.getAllByRole("button", { name: "Try again" });
    fireEvent.click(tries[0]!);
    expect(await screen.findByText(/Approved/, { selector: "div" })).toBeTruthy();
    expect(s.calls.length).toBe(1);
  });

  it("D6: Try again whose read works and shows nothing turns into the deliberate again-anyway press", async () => {
    serve({ writes: ["drop"], lists: [[], "fail", []] });
    await evaluate();
    await approve();
    await screen.findByText(/Approve and Deny wait/);
    fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]!);
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Approve again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("survivor 8: a 207 after a held again-anyway press clears the held line", async () => {
    serve({ writes: ["drop", { status: 207, body: { timeOffId: "t1", status: "requested" } }], lists: [[]] });
    await evaluate();
    await approve();
    await screen.findByText(/so it was probably not recorded/);
    fireEvent.click(screen.getByRole("button", { name: "Approve again anyway" }));
    expect(await screen.findByText(/The request was recorded, but the decision was not\. Press Approve or Deny again/)).toBeTruthy();
    expect(screen.queryByText(/probably not recorded/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Approve$/ })).toBeTruthy();
  });
});
