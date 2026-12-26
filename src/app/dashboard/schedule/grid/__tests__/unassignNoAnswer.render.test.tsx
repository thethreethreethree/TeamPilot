// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { readFileSync } from "node:fs";

/**
 * Sweep 2026-12-26: an unassign whose answer was lost said "Couldn't unassign … Try again." when it may have gone
 * through, and the grid still showed the person on the shift. The page now reads the schedule before saying anything.
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/components/ui/usePromptDialog", () => ({ useConfirmDialog: () => [async () => true, null] }));

import GridPage from "../page";
import { todayInTz, DEFAULT_SCHEDULE_SETTINGS } from "@/lib/schedule/settings";
import { SCHEDULE_EVENTS_MAX_S } from "@/lib/schedule/eventsRouteWindow";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const today = todayInTz(DEFAULT_SCHEDULE_SETTINGS.timezone);
const EMP = { id: "e1", companyId: "c1", name: "Pat Lee", role: null, employmentType: null, skills: [], certifications: [], maxHoursWeek: null, minHoursWeek: null, status: "active" };
const stateWith = (assigned: string[]) => ({
  state: { shifts: { s1: { id: "s1", date: today, start: "09:00", end: "17:00", requiredHeadcount: 1, requiredByRole: {}, assigned, status: "published" } }, timeOff: {}, availability: {}, coverageReqs: {} },
});

/** post: how the unassign answers; after: what a read after the press shows ("off", "on", or "fail"), or a list read by read. */
function serve(post: "throw" | { status: number; body: unknown }, afterArg: "off" | "on" | "fail" | Array<"off" | "on" | "fail">) {
  let readsAfter = 0;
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
      const after = Array.isArray(afterArg) ? (posted ? afterArg[Math.min(readsAfter++, afterArg.length - 1)]! : "on") : afterArg;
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

  // Review round 47 (a): with no answer, a read before the route's time is up may have come before the write, so
  // "They are still on this shift" could be false. It says the unassign may still be landing, holds that cell behind a
  // Check again that only reads, and decides when the route's time plus the margin has passed since the press.
  it("with no answer and a read that still shows them on before the route's time, says it may still be landing, then decides", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve("throw", "on");
    render(<GridPage />);
    await press();
    const line = await screen.findByText(/the unassign may still be landing/);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect(screen.queryByText(/Couldn't unassign/)).toBeNull();
    expect((screen.getByTitle("Unassign Pat Lee from this shift") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(screen.queryByText(/Couldn't unassign/)).toBeNull();
    await act(async () => { vi.advanceTimersByTime((SCHEDULE_EVENTS_MAX_S + 16) * 1000); });
    expect(await screen.findByText("Couldn't unassign Pat Lee. They are still on this shift. Try again.")).toBeTruthy();
    expect(screen.queryByText(/may still be landing/)).toBeNull();
    expect((screen.getByTitle("Unassign Pat Lee from this shift") as HTMLButtonElement).disabled).toBe(false);
  });

  it("while it may still be landing, a Check again that shows them off shows the grid without them", async () => {
    serve("throw", ["on", "off"]);
    render(<GridPage />);
    await press();
    await screen.findByText(/the unassign may still be landing/);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.queryByTitle("Unassign Pat Lee from this shift")).toBeNull());
    expect(screen.queryByText(/may still be landing/)).toBeNull();
    expect(screen.queryByText(/Couldn't unassign/)).toBeNull();
  });

  // Review round 47 (b): a gone shift showed its reason and left the stale cell on screen.
  it("a 409 gone refusal gives the reason and reads the schedule again", async () => {
    const reads = serve({ status: 409, body: { error: "That shift no longer exists. The schedule changed since this page loaded.", gone: true } }, "off");
    render(<GridPage />);
    await press();
    expect(await screen.findByText("Couldn't unassign Pat Lee. That shift no longer exists. The schedule changed since this page loaded.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTitle("Unassign Pat Lee from this shift")).toBeNull());
    expect(reads()).toBe(2);
  });

  it("SCHEDULE_EVENTS_MAX_S is the events route's own maxDuration", () => {
    const route = readFileSync("src/app/api/schedule/events/route.ts", "utf8");
    expect(SCHEDULE_EVENTS_MAX_S).toBe(Number(route.match(/export const maxDuration = (\d+);/)?.[1]));
  });

  it("a refusal gives the route's own reason", async () => {
    serve({ status: 403, body: { error: "Only a manager can change shifts." } }, "on");
    render(<GridPage />);
    await press();
    expect(await screen.findByText("Couldn't unassign Pat Lee. Only a manager can change shifts.")).toBeTruthy();
  });
});

/**
 * Review round 48: the page kept one "may still be landing" slot, so two unassigns that both lost their answer shared it.
 * The first one's timer settling cleared the second's line and gave its Unassign back while that one could still be
 * landing. Each lost unassign now keeps its own hold, keyed by shift and person.
 */
describe("Schedule grid: two unassigns that both lost their answer", () => {
  const EMP2 = { ...EMP, id: "e2", name: "Sam Roe" };
  it("each keeps its own line and its own held Unassign; the first settling leaves the second held", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/schedule/events") && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.includes("/api/schedule/events")) {
        return new Response(JSON.stringify(stateWith(["e1", "e2"])), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("/api/schedule/employees")) return new Response(JSON.stringify({ employees: [EMP, EMP2] }), { status: 200 });
      return new Response("{}", { status: 404 });
    }));
    render(<GridPage />);
    const pat = () => screen.getByTitle("Unassign Pat Lee from this shift") as HTMLButtonElement;
    const sam = () => screen.getByTitle("Unassign Sam Roe from this shift") as HTMLButtonElement;
    await press();
    await screen.findByText(/shows Pat Lee on this shift, but the unassign may still be landing/);
    await act(async () => { vi.advanceTimersByTime(10_000); });
    fireEvent.click(sam());
    await screen.findByText(/shows Sam Roe on this shift, but the unassign may still be landing/);
    expect(pat().disabled).toBe(true);
    expect(sam().disabled).toBe(true);
    // Past the first press's window, not the second's: only Pat's hold settles.
    await act(async () => { vi.advanceTimersByTime((SCHEDULE_EVENTS_MAX_S + 15) * 1000 - 10_000 + 1_000); });
    expect(await screen.findByText("Couldn't unassign Pat Lee. They are still on this shift. Try again.")).toBeTruthy();
    expect(screen.queryByText(/shows Pat Lee on this shift, but the unassign may still be landing/)).toBeNull();
    expect(screen.getByText(/shows Sam Roe on this shift, but the unassign may still be landing/).closest("[role=status]")).toBeTruthy();
    expect(pat().disabled).toBe(false);
    expect(sam().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(await screen.findByText("Couldn't unassign Sam Roe. They are still on this shift. Try again.")).toBeTruthy();
    await waitFor(() => expect(sam().disabled).toBe(false));
    expect(screen.queryByText(/may still be landing/)).toBeNull();
  });
});
