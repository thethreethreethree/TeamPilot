// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review round 41 on recording a time-off decision with no answer.
 *  · D8: a press while the list's first read was still on its way took the empty list as "nothing before", so a
 *    matching request already there was taken for this press. The list is now searched for this request's own id
 *    (sweep 2026-12-25), so another request with the same person and dates is never taken for it.
 *  · TO6: an older undecided request with the same person and dates, listed before the press, is never adopted as this
 *    press's request and decided.
 *  · The recorded list's own Try again settles a decision waiting on it, so the buttons do not stay shut over a list
 *    that reads fine.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T12:00:00")); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const ROW = { id: "t9", employeeId: "e1", employeeName: "Robin Shift", type: "vacation", start: "2026-12-28", end: "2026-12-29", status: "approved" };
const OLD_PENDING = { ...ROW, id: "t1", status: "requested" };

function serve(lists: Array<"fail" | "hold" | unknown[]>) {
  const st = { posts: [] as Array<{ url: string; body: unknown }>, reads: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] });
    if (url.includes("/api/schedule/timeoff/evaluate")) return ok({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "" }, resolutionsByShift: [], proposal: null });
    if (init?.method === "POST") {
      st.posts.push({ url, body: JSON.parse(String(init.body)) });
      throw new TypeError("Failed to fetch");
    }
    if (url.includes("/api/schedule/timeoff")) {
      const l = lists[Math.min(st.reads++, lists.length - 1)]!;
      if (l === "hold") {
        await new Promise<void>((r) => { st.release = r; });
        return ok({ timeOff: [ROW] });
      }
      if (l === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) };
      return ok({ timeOff: l });
    }
    return ok({});
  }));
  return st;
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

describe("Time off, review round 41", () => {
  it("D8: pressed while the list's first read is still on its way, another matching request read after is never taken for this press", async () => {
    const st = serve(["hold", [ROW]]);
    await evaluate();
    await approve();
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect(screen.queryByText(/^Approved$/)).toBeNull();
    expect(screen.getByRole("button", { name: "Approve again anyway" })).toBeTruthy();
    st.release();
    expect(st.posts).toHaveLength(1);
  });

  it("TO6: an older undecided identical request listed before the press is never adopted and decided", async () => {
    const st = serve([[OLD_PENDING]]);
    await evaluate();
    await screen.findByText("Recorded time off");
    await approve();
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect(screen.queryByText(/The request was recorded, but the decision was not/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve again anyway" }));
    await waitFor(() => expect(st.posts).toHaveLength(2));
    // The deliberate press sends this request again by its own name; it never decides the older one through the events route.
    expect(st.posts.every((p) => p.url === "/api/schedule/timeoff")).toBe(true);
    const ids = st.posts.map((p) => (p.body as { timeOffId: string }).timeOffId);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).not.toBe(OLD_PENDING.id);
  });

  it("the recorded list's Try again settles a decision waiting on a failed read", async () => {
    const st = serve([[], "fail", []]);
    await evaluate();
    await approve();
    await screen.findByText(/Approve and Deny wait/);
    const listLine = screen.getByText(/Recorded time off couldn.t be loaded/);
    const tryList = listLine.closest("[role=alert]")!.querySelector("button")!;
    fireEvent.click(tryList);
    expect(await screen.findByText(/so it was probably not recorded/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Approve again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(st.posts).toHaveLength(1);
  });
});
