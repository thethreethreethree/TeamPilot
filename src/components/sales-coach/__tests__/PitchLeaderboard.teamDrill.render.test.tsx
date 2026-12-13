// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { PitchLeaderboard } from "../PitchLeaderboard";

/**
 * Online Sales revision 2026-12-13: a rep sees the team board and opens a teammate to learn from them — their numbers,
 * what they handle well and struggle with, and only the clips they approved for the team. Sales Coach's board stays a
 * plain list.
 */
const row = (over: Record<string, unknown> = {}) => ({
  repId: "r1", fullName: "John Rep", total_points: 180, counted: 3, pitchesTotal: 4, avgPitchScore: 60, bestPitchScore: 70, prizeEligible: false, rank: 1, ...over,
});
const TEAM = {
  period: "week", managerView: false, teamView: true, meId: "me",
  rows: [row(), row({ repId: "me", fullName: "Me", total_points: 90, rank: 2 })],
  standing: null, gaps: { behind: null, ahead: null }, skippedPreVerdict: 0, capped: false,
};
const PEER = {
  name: "John Rep", days: 90, calls: 5, callsRead: 5,
  well: [{ type: "timing", label: "Timing", raised: 4, handled: 4, rate: 1 }],
  struggle: [{ type: "price", label: "Price", raised: 3, handled: 1, rate: 1 / 3 }],
};
const LIB = { available: true, isManager: false, items: [
  { id: "i1", repId: "r1", clip: { title: "Not interested, turned around" }, callLabel: null, folderName: "Objections" },
  { id: "i2", repId: "someone-else", clip: { title: "Other rep clip" }, callLabel: null, folderName: "Objections" },
] };

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockImplementation(async (url: string) => {
    const body = url.includes("/leaderboard") ? TEAM : url.includes("/peers/") ? PEER : LIB;
    return { ok: true, json: async () => body };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); fetchMock.mockReset(); });

describe("the Online Sales team board", () => {
  it("lists every teammate by name, and opening one shows their objections and only their shared clips", async () => {
    render(<PitchLeaderboard module="remote_sales" />);
    const john = await screen.findByRole("button", { name: /John Rep/ });
    expect(john.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(john);
    expect(john.getAttribute("aria-expanded")).toBe("true");
    await screen.findByText("Timing");
    expect(screen.getByText("Price")).toBeTruthy();
    expect(screen.getByText("Handles well")).toBeTruthy();
    expect(screen.getByText("Struggles with")).toBeTruthy();
    const clip = await screen.findByRole("link", { name: "Not interested, turned around" });
    expect(clip.getAttribute("href")).toBe("/dashboard/remote-sales/library?scope=company&item=i1");
    expect(screen.queryByText("Other rep clip")).toBeNull();
    expect(fetchMock.mock.calls.some(([u]) => String(u) === "/api/coach/remote/peers/r1")).toBe(true);
  });

  it("closes again on a second click", async () => {
    render(<PitchLeaderboard module="remote_sales" />);
    const john = await screen.findByRole("button", { name: /John Rep/ });
    fireEvent.click(john);
    await screen.findByText("Timing");
    fireEvent.click(john);
    await waitFor(() => expect(screen.queryByText("Timing")).toBeNull());
  });

  it("says so when their objections fail to load, rather than showing an empty profile", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes("/peers/")) return { ok: false, json: async () => ({}) };
      return { ok: true, json: async () => (url.includes("/leaderboard") ? TEAM : LIB) };
    });
    render(<PitchLeaderboard module="remote_sales" />);
    fireEvent.click(await screen.findByRole("button", { name: /John Rep/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn.t be loaded/);
  });

  it("Sales Coach's board stays a plain list with nothing to open", async () => {
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ ...TEAM, teamView: false, managerView: true }) }));
    render(<PitchLeaderboard />);
    await screen.findByText("John Rep");
    expect(screen.queryByRole("button", { name: /John Rep/ })).toBeNull();
  });
});
