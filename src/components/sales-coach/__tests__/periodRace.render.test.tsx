// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
vi.mock("../MyProgress", () => ({ MyProgress: () => null }));

import { Scoreboard } from "../Scoreboard";
import { PitchLeaderboard } from "../PitchLeaderboard";

/**
 * Switching the period starts a second read while the first may still be in flight. A slower answer for the
 * period the manager LEFT must not land after the one they chose, or one period's standings sit under the
 * other's label (review 2026-12-14). Each fetch is held until the test releases it, so the order is forced.
 */

type Held = { url: string; release: (body: unknown) => void };

function holdFetches() {
  const held: Held[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string) =>
        new Promise((resolve) => {
          held.push({ url, release: (body) => resolve({ ok: true, status: 200, json: async () => body }) });
        }),
    ),
  );
  return held;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const scoreRow = (name: string) => ({
  agent_id: name, full_name: name, sessions: 1, total_points: 10, avg_points: 10, best_points: 10, deals: 0,
});
const scoreBody = (period: string, name: string) => ({ period, managerView: true, rows: [scoreRow(name)], meId: "x", meRank: null });

describe("Scoreboard — an earlier period's late answer does not overwrite the chosen one", () => {
  it("keeps This week's rows when the All time answer arrives last", async () => {
    const held = holdFetches();
    render(<Scoreboard />);
    await waitFor(() => expect(held.length).toBe(1)); // the default "all" read, still in flight
    fireEvent.click(screen.getByText("This week"));
    await waitFor(() => expect(held.length).toBe(2));
    expect(held[1]!.url).toContain("period=week");
    await act(async () => held[1]!.release(scoreBody("week", "Week Rep")));
    await screen.findByText("Week Rep");
    await act(async () => held[0]!.release(scoreBody("all", "AllTime Rep")));
    expect(screen.queryByText("AllTime Rep")).toBeNull();
    expect(screen.getByText("Week Rep")).toBeTruthy();
  });
});

const boardRow = (name: string) => ({
  repId: name, fullName: name, total_points: 50, counted: 6, pitchesTotal: 6, avgPitchScore: 50, bestPitchScore: 60,
  prizeEligible: true, rank: 1,
});
const boardBody = (period: string, name: string) => ({
  period, managerView: true, rows: [boardRow(name)], meId: "x", standing: null, gaps: { behind: null, ahead: null },
  boardSize: 1, skippedPreVerdict: 0, capped: false,
});

describe("PitchLeaderboard — an earlier period's late answer does not overwrite the chosen one", () => {
  it("keeps All time's ranking when the This week answer arrives last", async () => {
    const held = holdFetches();
    render(<PitchLeaderboard />);
    await waitFor(() => expect(held.length).toBe(1)); // the default "week" read, still in flight
    fireEvent.click(screen.getByText("All time"));
    await waitFor(() => expect(held.length).toBe(2));
    expect(held[1]!.url).toContain("period=all");
    await act(async () => held[1]!.release(boardBody("all", "AllTime Rep")));
    await screen.findAllByText("AllTime Rep");
    await act(async () => held[0]!.release(boardBody("week", "Week Rep")));
    expect(screen.queryByText("Week Rep")).toBeNull();
    expect(screen.getAllByText("AllTime Rep").length).toBeGreaterThan(0);
  });
});
