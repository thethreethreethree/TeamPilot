// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { TrackerAdoption } from "../TrackerAdoption";

/**
 * The 30/90-day toggle stays clickable while a read is in flight. A slower answer for the period the manager LEFT
 * must not land after the one they chose, or one window's rate shows under the other's label (review 2026-12-14).
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const body = (said: number, since: string) => ({
  calls: 10, said, rate: said / 10, since, days: 30, reps: [], weeks: [], awaitingAnalysis: 0, goal: null, goalStatus: null, canSetGoal: false,
});

describe("TrackerAdoption — the period left behind cannot land last", () => {
  it("keeps the 30-day rate when the 90-day answer arrives after it", async () => {
    const held: Array<{ url: string; release: (b: unknown) => void }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => new Promise((resolve) => held.push({ url: String(url), release: (b) => resolve({ ok: true, json: async () => b }) }))),
    );
    render(<TrackerAdoption trackerId="t1" />);
    await waitFor(() => expect(held.length).toBe(1));
    expect(held[0]!.url).toContain("days=90");
    fireEvent.click(screen.getByText("30 days"));
    await waitFor(() => expect(held.length).toBe(2));
    held[1]!.release(body(3, "2026-11-14"));
    expect(await screen.findByText(/\(3 of 10\)/)).toBeTruthy();
    held[0]!.release(body(8, "2026-09-15"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/\(8 of 10\)/)).toBeNull();
    expect(screen.getByText(/\(3 of 10\)/)).toBeTruthy();
  });
});
