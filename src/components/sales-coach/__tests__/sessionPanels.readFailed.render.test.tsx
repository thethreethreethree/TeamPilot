// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { TrackerHitChips } from "../TrackerHitChips";
import { FollowThroughPanel } from "../FollowThroughPanel";

/**
 * Two session panels that vanished when their read failed (review 2026-12-14): no "Keyword trackers" section reads
 * as "no tracker was said", no follow-through reads as "no callbacks". A 5xx is said; a genuine empty stays quiet.
 */

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const answer = (status: number, body: unknown = {}) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status < 400, status, json: async () => body })));

describe("TrackerHitChips", () => {
  it("a failed read says so", async () => {
    answer(500);
    render(<TrackerHitChips sessionId="s1" />);
    expect(await screen.findByText(/Couldn.t load keyword tracker hits/)).toBeTruthy();
  });
  it("no hits stays quiet", async () => {
    answer(200, { available: true, hits: [] });
    const { container } = render(<TrackerHitChips sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(container.textContent).toBe("");
  });
});

describe("FollowThroughPanel", () => {
  it("a failed read says so", async () => {
    answer(500);
    render(<FollowThroughPanel sessionId="s1" />);
    expect(await screen.findByText(/Couldn.t load this call.s follow-through/)).toBeTruthy();
  });
  it("a session it cannot see (404) stays quiet", async () => {
    answer(404);
    const { container } = render(<FollowThroughPanel sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(container.textContent).toBe("");
  });
});
