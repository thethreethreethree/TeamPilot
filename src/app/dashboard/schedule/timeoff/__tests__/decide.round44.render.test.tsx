// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review round 44. A press sent again after a decision that went through: the route now records nothing when the same
 * decision is on record, and refuses a different one with 409 and a sentence naming the decision that stands. The page
 * says that sentence, lets go of the held "… again anyway", and reads the list again.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));

import TimeOffPage from "../page";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-25T12:00:00")); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const REFUSED = "This time off was already approved, so it was not denied. Nothing new was recorded.";

function serve(answers: Array<"drop" | { status: number; body: unknown }>) {
  const st = { posts: [] as Array<{ url: string; body: unknown }>, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.includes("/api/schedule/employees")) return ok({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] });
    if (url.includes("/api/schedule/timeoff/evaluate")) return ok({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "" }, resolutionsByShift: [], proposal: null });
    if (init?.method === "POST") {
      st.posts.push({ url, body: JSON.parse(String(init.body)) });
      const a = answers[st.posts.length - 1] ?? "drop";
      if (a === "drop") throw new TypeError("Failed to fetch");
      return { ok: a.status < 300, status: a.status, json: async () => a.body };
    }
    if (url.includes("/api/schedule/timeoff")) {
      st.reads += 1;
      return ok({ timeOff: [], today: "2026-12-25" });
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

describe("Time off, review round 44", () => {
  it("Deny again anyway after an Approve that went through: the route's sentence, the plain buttons back, and the list read", async () => {
    const st = serve(["drop", { status: 409, body: { error: REFUSED, decided: "approved", timeOffId: "x" } }]);
    await evaluate();
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    const anyway = await screen.findByRole("button", { name: "Deny again anyway" });
    const reads = st.reads;
    fireEvent.click(anyway);
    expect((await screen.findByRole("alert")).textContent).toBe(REFUSED);
    await waitFor(() => expect(st.reads).toBeGreaterThan(reads));
    expect(screen.getByRole("button", { name: /^Deny$/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
    expect(screen.queryByText(/^Denied$/)).toBeNull();
    // Both presses named the same request, so the route could find the decision on record.
    expect(st.posts).toHaveLength(2);
    expect((st.posts[1]!.body as { timeOffId: string }).timeOffId).toBe((st.posts[0]!.body as { timeOffId: string }).timeOffId);
  });

  it("the same decision already on record is said as done", async () => {
    serve(["drop", { status: 201, body: { timeOffId: "x", status: "approved", alreadyRecorded: true } }]);
    await evaluate();
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve again anyway" }));
    expect((await screen.findByText(/^\s*Approved\.$/)).closest("[role=status]")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /again anyway/ })).toBeNull();
  });
});
