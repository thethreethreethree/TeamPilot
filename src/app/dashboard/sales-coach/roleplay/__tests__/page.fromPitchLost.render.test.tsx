// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

/**
 * Sweep 2026-12-26: a practice rebuilt from a recorded pitch (?pitchId) is a paid AI run, asked for on load and never
 * saved. A lost answer dropped it silently, and a reload paid for it again while the first was still running. Now a lost
 * answer, or the route's 409 busy answer, says the rebuild may still be running with a role="status" line, a reload
 * inside the route's minute plus the margin asks for nothing, and then one role="alert" sentence offers to rebuild it.
 * A refusal with a sentence is said with role="alert". What the rep typed into the situation box is never replaced.
 */
const PID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WHAT = "The practice rebuilt from this pitch";
const OFF = "it is not asked for again";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});
function serve(post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).endsWith("/practice-scenario/from-pitch") && init?.method === "POST") {
      paid.push(JSON.parse(String(init.body)));
      return post();
    }
    return json({});
  }));
  return paid;
}
const open = () => {
  window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?pitchId=${PID}`);
  return render(<RoleplayPage />);
};
const situation = () => screen.getByLabelText("Describe the situation (optional)") as HTMLInputElement;

describe("Role play from a pitch whose answer was lost", () => {
  it("no answer says the rebuild may still be running; a reload inside the window asks for nothing; then one alert and a rebuild that keeps typed text", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => { throw new TypeError("Failed to fetch"); });
    const first = open();
    const line = await screen.findByText(new RegExp(heldRunLine({ busy: false }, WHAT, OFF).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    expect(line.getAttribute("role")).toBe("status");
    first.unmount();
    open();
    expect(await screen.findByText(new RegExp(heldRunLine({ busy: false }, WHAT, OFF).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeTruthy();
    expect(paid).toHaveLength(1);
    fireEvent.change(situation(), { target: { value: "Renewing homeowner, burned before" } });
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(paid).toHaveLength(1);
    vi.stubGlobal("fetch", vi.fn(async () => json({ scenario: { title: "The skeptical homeowner", persona: "Guarded homeowner", situation: "Pushed back on price." }, focus: "Price" })));
    fireEvent.click(screen.getByRole("button", { name: "Rebuild it from the pitch" }));
    await waitFor(() => expect(screen.queryByText(freedRunLine(WHAT))).toBeNull());
    expect(situation().value).toBe("Renewing homeowner, burned before");
  });
  // Review round 47: a 504 is the platform stopping the rebuild before it let go of its claim, so freeing it at once
  // offered a press that only got the busy answer. It is held, across a reload, until that claim goes stale.
  it("a 504 is held until the server lets go of its run, across a reload, then one alert", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => json({}, 504));
    const stopped = new RegExp(heldRunLine({ busy: false, stopped: true }, WHAT, OFF).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const first = open();
    expect((await screen.findByText(stopped)).getAttribute("role")).toBe("status");
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    first.unmount();
    await act(async () => { vi.advanceTimersByTime(80_000); });
    open();
    // The line says when the rebuild comes back (review round 49).
    expect((await screen.findByText(stopped)).textContent).toContain("It comes back");
    expect(paid).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) + LOST_MARGIN_MS - 80_000 + 2000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    expect(paid).toHaveLength(1);
  });
  it("a reload after the window asks again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => json({}, 502));
    const first = open();
    await screen.findByText(/may still be being written/);
    first.unmount();
    await act(async () => { vi.advanceTimersByTime(76_000); });
    open();
    await waitFor(() => expect(paid).toHaveLength(2));
  });
  it("the route's busy answer holds it with the busy line, and a reload pays for nothing more", async () => {
    const paid = serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    const first = open();
    expect((await screen.findByText(/is already being written/)).getAttribute("role")).toBe("status");
    first.unmount();
    open();
    expect(await screen.findByText(/is already being written/)).toBeTruthy();
    expect(paid).toHaveLength(1);
  });
  it("a refusal with a sentence is said as an alert", async () => {
    serve(async () => json({ error: "Pitch not found or not accessible." }, 404));
    open();
    expect((await screen.findByText("Pitch not found or not accessible.")).getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/may still be being written/)).toBeNull();
  });
});
