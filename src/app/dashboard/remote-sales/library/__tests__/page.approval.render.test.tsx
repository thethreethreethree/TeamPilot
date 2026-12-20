// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Review 2026-12-15: "Ask again" showed on the rep's own call and to non-managers, and the share route refuses both.
 * The rep now shares their own call themselves; only a manager asks.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import LibraryPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
const waiting = (mine: boolean) => ({ id: "a", folderId: "f", folderName: "Team examples", sessionId: "s-a", callLabel: "Acme", channel: "phone", repId: "rae", repName: "Rae", addedByName: null, note: null, clip: null, audioUrl: null, canOpenCall: true, canRemove: false, approved: false, pitchId: "p-a", mine, addedAt: "2026-11-25T10:00:00Z" });
const stub = (isManager: boolean, mine: boolean, posts: unknown[] = [], over: Record<string, unknown> = {}) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      posts.push({ url, body: JSON.parse(init.body!) });
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: true, json: async () => ({ available: true, isManager, items: [{ ...waiting(mine), ...over }], folders: [] }) };
  }));

describe("Library — who answers an approval", () => {
  it("the rep's own call: they share it themselves, no 'Ask again'", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    const posts: Array<{ url: string; body: unknown }> = [];
    stub(false, true, posts);
    render(<LibraryPage />);
    expect(await screen.findByText(/Waiting on your approval/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Share it with the team" }));
    expect(await screen.findByText(/Shared\. Your team can hear it now/)).toBeTruthy();
    expect(posts).toEqual([{ url: "/api/coach/sales-session/pitch-recordings/share", body: { pitchId: "p-a", kind: "granted" } }]);
  });
  it("a manager asks the rep again", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    stub(true, false);
    render(<LibraryPage />);
    expect(await screen.findByText(/Waiting on Rae.s approval/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask again" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share it with the team" })).toBeNull();
  });
  it("a call coached without the rubric never promises an approval, to the rep or a manager (supervisor 2026-12-20)", async () => {
    for (const [isManager, mine] of [[false, true], [true, false]] as const) {
      window.history.replaceState(null, "", "/x?scope=company");
      stub(isManager, mine, [], { notRubric: true, pitchId: null });
      render(<LibraryPage />);
      expect(await screen.findByText(/Coached without the rubric: only the rep and their managers can hear it/)).toBeTruthy();
      expect(screen.queryByText(/Waiting on/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Share it with the team" })).toBeNull();
      cleanup();
    }
  });
  it("anyone else sees neither button", async () => {
    window.history.replaceState(null, "", "/x?scope=company");
    stub(false, false);
    render(<LibraryPage />);
    await screen.findByText(/Waiting on Rae.s approval/);
    expect(screen.queryByRole("button", { name: "Ask again" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Share it with the team" })).toBeNull();
  });
});
