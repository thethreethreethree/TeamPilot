// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** 2026-12-24 sweep: a failed read said only "Couldn't load", with nothing to press but a reload. */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));

import MyGrowthPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("My growth: a failed read says what did not load and offers Try again", () => {
  it("Try again reads once more and shows the page", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      reads += 1;
      if (reads === 1) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ snapshot: { totalAnalyses: 1, totalGraded: 2 } }) };
    }));
    render(<MyGrowthPage />);
    await screen.findByText(/Couldn.t load what the System has noticed about your messages\./);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/We don.t have enough yet\./)).toBeTruthy();
    expect(reads).toBe(2);
    expect(screen.queryByText(/Couldn.t load what the System has noticed/)).toBeNull();
  });

  it("a signed-out read offers Sign in, and a dropped connection shows the plain line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: "Not authenticated." }) })));
    const first = render(<MyGrowthPage />);
    await screen.findByText(/Your sign-in has ended\. Sign in again\./);
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    first.unmount();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<MyGrowthPage />);
    await screen.findByText(/Couldn.t load what the System has noticed/);
    expect(screen.queryByText(/sign-in has ended/)).toBeNull();
  });
});
