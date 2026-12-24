// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { CoachingImpact } from "../CoachingImpact";
import { MyWorkOnLoader } from "../MyWorkOn";
import { PrivateCallToggle } from "../PrivateCallToggle";

/**
 * 2026-12-24 sweep: Coaching and win rate, What you need to work on, and the private-call check each said to reload
 * when their read failed. Each now has Try again, which reads once more.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
const bad = () => new Response("{}", { status: 500 });
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;
function serve(okBody: unknown) {
  const state = { down: true, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async () => { state.reads += 1; return state.down ? bad() : ok(okBody); }));
  return state;
}

describe("reload lines now offer Try again", () => {
  it("Coaching and win rate reads again", async () => {
    const st = serve({ reps: [] });
    render(<CoachingImpact />);
    const line = await lineOf(/Couldn.t read the deals and coaching behind this/);
    expect(line.textContent).not.toMatch(/Reload/);
    st.down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No deals closed on your team/)).toBeTruthy();
    expect(st.reads).toBe(2);
  });
  it("What you need to work on reads again and shows Loading meanwhile", async () => {
    const st = serve({ aggregate: null });
    render(<MyWorkOnLoader />);
    const line = await lineOf(/Couldn.t load what you need to work on/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(screen.getByText(/Loading what you need to work on/)).toBeTruthy();
    await vi.waitFor(() => expect(st.reads).toBe(2));
    expect(await screen.findByText(/Couldn.t load what you need to work on/)).toBeTruthy();
  });
  it("the private-call check asks again and shows the answer", async () => {
    const st = serve({ available: true, canSet: false, private: true });
    render(<PrivateCallToggle sessionId="s1" />);
    const line = await lineOf(/Couldn.t check whether this call is private/);
    expect(line.textContent).not.toMatch(/Reload/);
    st.down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Private call.")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t check whether/)).toBeNull();
  });
});
