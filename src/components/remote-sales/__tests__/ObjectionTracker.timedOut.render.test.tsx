// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";

/**
 * Review round 48. A 504 means the platform stopped the read at its maxDuration, before the route let go of its run
 * claim, so a press before the claim goes stale is refused as busy. Read recent calls stays held over that window with
 * the line that says the run stopped, and is freed only once the server has let go of it.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ObjectionTracker, READ_LOST_STOPPED } from "../ObjectionTracker";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

const MAX_S = 300;
const wire = { available: true, days: 90, calls: 4, callsRead: 0, callsUnusable: 0, types: [] };
const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
let posts = 0;
beforeEach(() => {
  posts = 0;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
    if (init?.method === "POST") {
      posts += 1;
      return Promise.resolve({ ok: false, status: 504, json: () => Promise.reject(new SyntaxError("html")) });
    }
    return res(wire);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const control = (text: string, root: HTMLElement = document.body) => {
  const el = within(root).getAllByText(text).map((n) => n.closest("button")).find(Boolean);
  if (!el) throw new Error(`No button reads "${text}"`);
  return el as HTMLButtonElement;
};
let pressedAt = 0;
const advanceTo = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(Math.max(0, pressedAt + ms - Date.now()));
  });
};

describe("ObjectionTracker: Read recent calls stopped by the platform (504)", () => {
  it("stays held with the stopped line past the route's time plus the margin, and is freed only after the claim's window", async () => {
    render(<ObjectionTracker />);
    await screen.findByText(/have been read for objections yet|has been read for objections yet|None of the 4/);
    const btn = await waitFor(() => control("Read recent calls"));
    pressedAt = Date.now();
    fireEvent.click(btn);
    expect((await screen.findByText(READ_LOST_STOPPED)).closest('[role="status"]')).toBeTruthy();
    await advanceTo(MAX_S * 1000 + LOST_MARGIN_MS + 5_000);
    expect(screen.getByText(READ_LOST_STOPPED).closest('[role="status"]')).toBeTruthy();
    expect(control("Read recent calls").disabled).toBe(true);
    await advanceTo(claimStaleMs(MAX_S) + LOST_MARGIN_MS - 1_000);
    expect(control("Read recent calls").disabled).toBe(true);
    await advanceTo(claimStaleMs(MAX_S) + LOST_MARGIN_MS + 1_000);
    await waitFor(() => expect(control("Read recent calls again anyway").disabled).toBe(false));
    expect(screen.queryByText(READ_LOST_STOPPED)).toBeNull();
    expect(posts).toBe(1);
  });
});
