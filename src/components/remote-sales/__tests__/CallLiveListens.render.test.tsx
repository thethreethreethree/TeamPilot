// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CallLiveListens } from "../CallLiveListens";

/** Review round 64: who listened to a call live, on the call's page for its rep to see. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("Listened to live", () => {
  it("shows nothing when nobody listened", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ listens: [] }))));
    const { container } = render(<CallLiveListens sessionId="s1" live={false} />);
    await flush();
    expect(container.textContent).toBe("");
  });
  it("names each listener, and the caller's own as You", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ listens: [
      { at: "2026-12-26T10:02:00Z", you: false, name: "Dana Reyes" },
      { at: "2026-12-26T10:15:00Z", you: true, name: "Sam Lee" },
    ] }))));
    render(<CallLiveListens sessionId="s1" live={false} />);
    await flush();
    expect(screen.getByRole("region", { name: "Listened to live" })).toBeTruthy();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items[0]).toMatch(/^Dana Reyes started listening at /);
    expect(items[1]).toMatch(/^You started listening at /);
  });
  it("a failed check says so, not nobody, and Try again only reads", async () => {
    let ok = false;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.method ?? "GET").toBe("GET");
      expect(url).toBe("/api/coach/remote/s1/live-listens");
      return ok ? new Response(JSON.stringify({ listens: [{ at: "2026-12-26T10:02:00Z", you: false, name: "Dana Reyes" }] })) : new Response("{}", { status: 503 });
    });
    vi.stubGlobal("fetch", f);
    render(<CallLiveListens sessionId="s1" live={false} />);
    await flush();
    expect(screen.getByRole("status").textContent).toMatch(/Couldn't check who listened to this call live/);
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await flush();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(/Dana Reyes started listening/)).toBeTruthy();
  });
  it("on a live call it checks again, so a listener shows up during the call", async () => {
    vi.useFakeTimers();
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ listens: n++ ? [{ at: "2026-12-26T10:02:00Z", you: false, name: "Dana Reyes" }] : [] }))));
    render(<CallLiveListens sessionId="s1" live />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByText(/Dana Reyes/)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(screen.getByText(/Dana Reyes started listening/)).toBeTruthy();
  });
  it("an ended call checks once", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async () => new Response(JSON.stringify({ listens: [] })));
    vi.stubGlobal("fetch", f);
    render(<CallLiveListens sessionId="s1" live={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(90_000); });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
