// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { StrictMode } from "react";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { TopNotices, SAMPLE_DATA_LINE } from "../TopNotices";

/**
 * Review round 55: the outage notice and the sample-data line sat in the page flow, under the full-window Sales Coach,
 * C.A.R.E and locked Remote Sales shells (fixed, z-60), so most signed-in people never saw them. They are now fixed at the
 * top above those shells, each with Hide. Also: React's development double run no longer hides the outage, and an open
 * tab is offered a new version while health answers 503.
 */
const down = { backend: { supabase: { reachable: false } }, capabilities: { llmReady: true, email: true, webhooks: true } };
const aiDown = { backend: { supabase: { reachable: false } }, capabilities: { llmReady: false, email: true, webhooks: true } };
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };

beforeEach(() => window.sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("TopNotices", () => {
  it("is fixed at the top, above the TopBar (z-30) and sidebar (z-40) and under every dialog (z-50 and up), review round 56", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { container } = render(<TopNotices />);
    const box = container.firstElementChild as HTMLElement;
    expect(box.className).toContain("fixed");
    expect(box.className).toContain("top-0");
    const z = Number(/z-\[(\d+)\]/.exec(box.className)?.[1]);
    expect(z).toBeGreaterThan(40);
    expect(z).toBeLessThan(50);
  });

  it("shows the sample-data line only for a sample company, and Hide keeps it away for this browser session", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { unmount } = render(<TopNotices />);
    expect(screen.queryByText(SAMPLE_DATA_LINE)).toBeNull();
    unmount();
    const second = render(<TopNotices sandbox />);
    expect(screen.getByText(SAMPLE_DATA_LINE)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText(SAMPLE_DATA_LINE)).toBeNull();
    second.unmount();
    render(<TopNotices sandbox />);
    await settle();
    expect(screen.queryByText(SAMPLE_DATA_LINE)).toBeNull();
  });

  it("Hide puts the outage line away until the parts that are down change", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    const answers = [down, aiDown];
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => answers.shift() ?? aiDown }) as unknown as Response));
    render(<TopNotices />);
    await settle();
    expect(screen.getByRole("status").textContent).toContain("Sign-in and your data");
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    await settle();
    expect(screen.getByRole("status").textContent).toContain("AI");
  });

  it("shows an outage under React's development double run", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json: async () => down }) as unknown as Response));
    render(<StrictMode><TopNotices /></StrictMode>);
    await settle();
    expect(screen.getByRole("status").textContent).toContain("Part of EloState is not working right now");
  });
});

describe("VersionWatcher during an outage", () => {
  it("offers the new version when health answers 503 with the new build", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_BUILD_COMMIT", "old");
    const { VersionWatcher } = await import("../VersionWatcher");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "down", build: { commit: "new" } }), { status: 503 })));
    render(<VersionWatcher />);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.getByText(/A new version of the app is available/)).toBeTruthy();
  });
});
