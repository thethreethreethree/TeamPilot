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
