// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MeetingTrendTile } from "../MeetingTrendTile";

/**
 * Review 2026-12-21: any failure hid the tile, so "couldn't load" looked the same as "nothing to show". A failed
 * load is now said; a caller the route refuses still sees nothing.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("MeetingTrendTile — a failed load is said", () => {
  it("a server error or a network failure shows a line, not nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    render(<MeetingTrendTile />);
    expect((await screen.findByRole("status")).textContent).toMatch(/Couldn.t load your meeting trend/);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    render(<MeetingTrendTile />);
    expect((await screen.findByRole("status")).textContent).toMatch(/Couldn.t load your meeting trend/);
  });
  it("a refused caller sees nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) })));
    const { container } = render(<MeetingTrendTile />);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
});
