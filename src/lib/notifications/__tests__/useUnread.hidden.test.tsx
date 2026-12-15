// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useUnreadNotifications } from "../useUnread";

/** The sidebar's unread dot (audit 2026-12-15): a background tab doesn't poll; it checks once when looked at again. */
let hidden = false;
Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });

afterEach(() => {
  hidden = false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useUnreadNotifications", () => {
  it("skips the minute poll while hidden and checks once on becoming visible", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => new Response(JSON.stringify({ notifications: [] })));
    vi.stubGlobal("fetch", f);
    renderHook(() => useUnreadNotifications());
    expect(f).toHaveBeenCalledTimes(1);
    hidden = true;
    await act(async () => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    expect(f).toHaveBeenCalledTimes(1);
    hidden = false;
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(f).toHaveBeenCalledTimes(2);
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(f).toHaveBeenCalledTimes(3);
  });
});
