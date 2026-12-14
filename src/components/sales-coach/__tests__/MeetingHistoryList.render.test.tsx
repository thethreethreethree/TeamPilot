// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MeetingHistoryList } from "../MeetingHistoryList";

/** Your meetings (review 2026-12-15): a failed read used to hide the list, so someone with meetings saw none. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Your meetings", () => {
  it("a failed read says the meetings couldn't load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    render(<MeetingHistoryList />);
    expect(await screen.findByText(/Couldn.t load your meetings/)).toBeTruthy();
  });
  it("no meetings still shows nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ meetings: [] }) })));
    const { container } = render(<MeetingHistoryList />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
});

describe("Your meetings — the day shown", () => {
  it("an evening meeting in New York is listed on that day, not the UTC day (review 2026-12-15)", async () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ meetings: [
        { id: "m1", title: "Pipeline review", kind: "internal", startedAt: "2026-12-15T00:30:00Z", endedAt: "2026-12-15T01:00:00Z" },
      ] }) })));
      render(<MeetingHistoryList />);
      expect(await screen.findByText(/Pipeline review/)).toBeTruthy();
      const text = document.body.textContent ?? "";
      expect(text).toMatch(/Dec 14, 2026/);
      expect(text).not.toMatch(/2026-12-15|Dec 15/);
    } finally {
      process.env.TZ = tz;
    }
  });
});
