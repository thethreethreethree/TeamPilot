// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Sweep 2026-12-26: an unassign whose answer was lost said "Couldn't unassign … Try again." when it may have gone
 * through, and the grid still showed the person on the shift. The page now reads the schedule before saying anything.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/components/ui/usePromptDialog", () => ({ useConfirmDialog: () => [async () => true, null] }));

import GridPage from "../page";
import { todayInTz, DEFAULT_SCHEDULE_SETTINGS } from "@/lib/schedule/settings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const today = todayInTz(DEFAULT_SCHEDULE_SETTINGS.timezone);
const EMP = { id: "e1", companyId: "c1", name: "Pat Lee", role: null, employmentType: null, skills: [], certifications: [], maxHoursWeek: null, minHoursWeek: null, status: "active" };
const stateWith = (assigned: string[]) => ({
  state: { shifts: { s1: { id: "s1", date: today, start: "09:00", end: "17:00", requiredHeadcount: 1, requiredByRole: {}, assigned, status: "published" } }, timeOff: {}, availability: {}, coverageReqs: {} },
});

/** post: how the unassign answers; after: what a read after the press shows ("off", "on", or "fail"). */
function serve(post: "throw" | { status: number; body: unknown }, after: "off" | "on" | "fail") {
  let posted = false;
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/schedule/events") && init?.method === "POST") {
      posted = true;
      if (post === "throw") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(post.body), { status: post.status, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/schedule/events")) {
      reads += 1;
      if (posted && after === "fail") throw new TypeError("Failed to fetch");
      const body = stateWith(posted && after === "off" ? [] : ["e1"]);
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/api/schedule/employees")) return new Response(JSON.stringify({ employees: [EMP] }), { status: 200 });
    return new Response("{}", { status: 404 });
  }));
  return () => reads;
}

const press = async () => fireEvent.click(await screen.findByTitle("Unassign Pat Lee from this shift"));

describe("Schedule grid: an unassign whose answer was lost", () => {
  it("reads the schedule, and when the person is off, shows the grid without them and says nothing failed", async () => {
    const reads = serve("throw", "off");
    render(<GridPage />);
    await press();
    await waitFor(() => expect(screen.queryByTitle("Unassign Pat Lee from this shift")).toBeNull());
    expect(reads()).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText(/Couldn't unassign/)).toBeNull();
  });

  it("when the read shows them still on, says so and keeps them", async () => {
    serve({ status: 504, body: {} }, "on");
    render(<GridPage />);
    await press();
    expect(await screen.findByText("Couldn't unassign Pat Lee. They are still on this shift. Try again.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("still on this shift");
  });

  it("when the read fails too, never says it failed, and says a second press is safe", async () => {
    serve("throw", "fail");
    render(<GridPage />);
    await press();
    const line = await screen.findByText(/may already be off this shift/);
    expect(line.textContent).toContain("could not be read to check");
    expect(line.textContent).toContain("Pressing Unassign again is safe");
    expect(screen.queryByText(/Couldn't unassign/)).toBeNull();
  });

  it("a refusal gives the route's own reason", async () => {
    serve({ status: 403, body: { error: "Only a manager can change shifts." } }, "on");
    render(<GridPage />);
    await press();
    expect(await screen.findByText("Couldn't unassign Pat Lee. Only a manager can change shifts.")).toBeTruthy();
  });
});
