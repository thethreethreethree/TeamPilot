// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Review round 56: health's 503 (the database isn't answering) now carries the build to open tabs, and a revisit then
 * reloaded the tab onto the sign-in page, which can't sign anyone in until the database is back. During a 503 the update
 * is offered with the banner only; once health answers 200 again the next revisit applies it.
 */
const reload = vi.fn();
let VersionWatcher: typeof import("../VersionWatcher").VersionWatcher;
let health: { status: number; body: unknown };

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_BUILD_COMMIT", "old");
  ({ VersionWatcher } = await import("../VersionWatcher"));
  health = { status: 503, body: { status: "down", build: { commit: "new" } } };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(health.body), { status: health.status })));
  Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true });
  window.sessionStorage.clear();
  reload.mockClear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const revisit = () => {
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("VersionWatcher while the database is down", () => {
  it("offers the update but never reloads by itself on a revisit or a safe checkpoint", async () => {
    render(<VersionWatcher />);
    await settle();
    expect(screen.getByText("A new version of the app is available.")).toBeTruthy();
    revisit();
    await settle(100);
    expect(screen.queryByText("Updating to the latest version…")).toBeNull(); // no "Updating" it won't do
    await settle(1600);
    act(() => { window.dispatchEvent(new Event("elostate:safe-to-update")); });
    await settle(1700);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText("A new version of the app is available.")).toBeTruthy();
  });

  it("applies the update on the next revisit once health answers 200 again", async () => {
    render(<VersionWatcher />);
    await settle();
    revisit();
    await settle(1700);
    expect(reload).not.toHaveBeenCalled();
    health = { status: 200, body: { status: "ok", build: { commit: "new" } } };
    revisit();
    await settle(1700);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a 503 that arrives during the reload beat stops the reload", async () => {
    health = { status: 200, body: { status: "ok", build: { commit: "new" } } };
    render(<VersionWatcher />);
    await settle();
    revisit(); // schedules the reload after a 1.5 s beat
    await settle(100);
    health = { status: 503, body: { status: "down", build: { commit: "new" } } };
    act(() => { window.dispatchEvent(new Event("elostate:safe-to-update")); }); // a fresh read lands inside the beat
    await settle(1700);
    expect(reload).not.toHaveBeenCalled();
  });
});
