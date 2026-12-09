// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { AgentGradeBadge, __resetEloReads } from "../AgentGradeBadge";

// 2026-12-10: each period toggle remounted a badge per rep, each re-reading /elo, until the route's rate limit refused
// them and the grade column went blank. One read per rep is now shared for a minute; a failed read is not kept.
const fetchMock = vi.fn();
beforeEach(() => {
  __resetEloReads();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = () =>
  ({ ok: true, json: async () => ({ elo: { rating: 1500, gamesPlayed: 0, provisional: true, lastDelta: 0 } }) }) as Response;

describe("AgentGradeBadge reads", () => {
  it("shares one read for the same rep across remounts", async () => {
    fetchMock.mockResolvedValue(ok());
    const first = render(<AgentGradeBadge agentId="r1" />);
    await screen.findByText(/needs a dissected/);
    first.unmount();
    render(<AgentGradeBadge agentId="r1" />);
    await screen.findByText(/needs a dissected/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("does not keep a failed read: the next badge asks again", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 429 } as Response).mockResolvedValueOnce(ok());
    const first = render(<AgentGradeBadge agentId="r2" />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    first.unmount();
    render(<AgentGradeBadge agentId="r2" />);
    await screen.findByText(/needs a dissected/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
