// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * 2026-12-24 sweep: filling a gap whose shift was deleted since the page loaded said "refresh and try again", and the
 * gap stayed on screen. The page now reads the gaps again itself and says the list is up to date.
 */
const toasts = vi.hoisted(() => ({ error: [] as string[][] }));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), info: vi.fn(), error: (...a: string[]) => toasts.error.push(a) }) }));

import CoveragePage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.error.length = 0;
});
const GAP = { shiftId: "s1", date: "2026-12-28", start: "09:00", end: "17:00", assigned: 0, gaps: [{ kind: "headcount", need: 1 }], candidates: [{ employeeId: "e2", name: "Sam Cover", currentHours: 20 }] };

function serve(assign: { status: number; body: unknown }) {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/schedule/events") && init?.method === "POST") return { ok: assign.status < 300, status: assign.status, json: async () => assign.body };
    if (url.includes("/api/schedule/coverage")) {
      reads += 1;
      return { ok: true, status: 200, json: async () => ({ requirements: [], gaps: reads === 1 ? [GAP] : [] }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  }));
  return () => reads;
}

describe("Coverage: filling a gap whose shift no longer exists", () => {
  it("reads the gaps again, so the gone shift leaves the list, and says so", async () => {
    const reads = serve({ status: 409, body: { error: "That shift no longer exists. The schedule changed since this page loaded.", gone: true } });
    render(<CoveragePage />);
    fireEvent.click(await screen.findByRole("button", { name: /Sam Cover/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Sam Cover/ })).toBeNull());
    expect(reads()).toBe(2);
    expect(toasts.error).toContainEqual(["Couldn't assign that shift", "That shift no longer exists. The gaps below are up to date."]);
  });

  it("another refusal keeps the gap and gives the reason", async () => {
    const reads = serve({ status: 422, body: { error: "Over hours." } });
    render(<CoveragePage />);
    fireEvent.click(await screen.findByRole("button", { name: /Sam Cover/ }));
    await waitFor(() => expect(toasts.error).toContainEqual(["Couldn't assign that shift", "Over hours."]));
    expect(reads()).toBe(1);
    expect(screen.getByRole("button", { name: /Sam Cover/ })).toBeTruthy();
  });
});
