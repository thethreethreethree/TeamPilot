// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { TrackerHitChips } from "@/components/sales-coach/TrackerHitChips";
import { RepSkillGrades } from "@/components/sales-coach/RepSkillGrades";
import { ElementResourceManager } from "@/components/sales-coach/ElementResources";
import { WinningEmails, resetWinningEmails } from "../WinningEmails";
import { WinLossBreakdown, type WinLossDeal } from "../WinLoss";
import { SkippedCalls } from "../SkippedCalls";

/**
 * 2026-12-24 sweep: six failure lines with nothing to press, or advice that did not work ("reopen to retry", "close and
 * open", "pick a period" when picking the same period changed nothing). Each now has Try again, which reads once more.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetWinningEmails();
});
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;
function serve(okBody: unknown) {
  const st = { down: true, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async () => { st.reads += 1; return st.down ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(okBody)); }));
  return st;
}
const tryAgain = (line: HTMLElement) => fireEvent.click(within(line).getByRole("button", { name: "Try again" }));

/** A read that fails first, then waits until released: shows what is on screen while Try again is reading. */
function serveHeld(okBody: unknown) {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async () => {
    reads += 1;
    if (reads === 1) return new Response("{}", { status: 500 });
    await held;
    return new Response(JSON.stringify(okBody));
  }));
  return { release: () => release() };
}

describe("while Try again reads", () => {
  it("the tracker line steps aside until the answer", async () => {
    const h = serveHeld({ available: true, hits: [] });
    render(<TrackerHitChips sessionId="s1" />);
    fireEvent.click(within(await lineOf(/Couldn.t load keyword tracker hits/)).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load keyword tracker hits/)).toBeNull());
    h.release();
  });
  it("Win and loss says it is loading what was said", async () => {
    const h = serveHeld({ mentions: {}, withCalls: [] });
    const d = (id: string, status: WinLossDeal["status"]): WinLossDeal => ({ id, repId: "r1", name: `Deal ${id}`, status, amount: 100, callCount: 2, source: null, createdAt: "2026-10-01T00:00:00Z", closedAt: "2026-11-01T00:00:00Z" });
    render(<WinLossBreakdown whose="mine" prospects={[d("1", "won"), d("2", "lost")]} onOpen={() => {}} nameOf={() => null} />);
    fireEvent.click(within(await lineOf(/Couldn.t load what was said/)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Loading what was said on these deals/)).toBeTruthy();
    h.release();
  });
});

describe("dead-end failure lines offer Try again", () => {
  it("keyword tracker hits", async () => {
    const st = serve({ available: true, hits: [] });
    const { container } = render(<TrackerHitChips sessionId="s1" />);
    const line = await lineOf(/Couldn.t load keyword tracker hits/);
    st.down = false;
    tryAgain(line);
    await vi.waitFor(() => expect(st.reads).toBe(2));
    await vi.waitFor(() => expect(container.textContent).toBe(""));
  });
  it("skill scores", async () => {
    const st = serve({ skills: [], processBreakdown: [] });
    render(<RepSkillGrades agentId="a1" />);
    const line = await lineOf(/Couldn.t load skill scores/);
    expect(line.textContent).not.toMatch(/reopen/);
    st.down = false;
    tryAgain(line);
    expect(await screen.findByText(/Not enough recorded sessions yet/)).toBeTruthy();
  });
  it("learning resources on the scorecard", async () => {
    const st = serve({ available: true, canEdit: true, resources: [] });
    render(<ElementResourceManager />);
    const line = await lineOf(/Couldn.t load the learning resources/);
    st.down = false;
    tryAgain(line);
    expect(await screen.findByRole("region", { name: "Learning resources on the scorecard" })).toBeTruthy();
  });
  it("emails that worked, without closing the list", async () => {
    const st = serve({ emails: [], considered: 0, days: 365, minSent: 10 });
    render(<WinningEmails onUse={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Emails that worked/ }));
    const line = await lineOf(/Couldn.t read which emails worked/);
    expect(line.textContent).not.toMatch(/Close and open/);
    st.down = false;
    tryAgain(line);
    expect(await screen.findByText(/No flow email has been sent 10 times/)).toBeTruthy();
  });
  it("what was said on closed deals", async () => {
    const st = serve({ mentions: {}, withCalls: [] });
    const d = (id: string, status: WinLossDeal["status"]): WinLossDeal => ({ id, repId: "r1", name: `Deal ${id}`, status, amount: 100, callCount: 2, source: null, createdAt: "2026-10-01T00:00:00Z", closedAt: "2026-11-01T00:00:00Z" });
    render(<WinLossBreakdown whose="mine" prospects={[d("1", "won"), d("2", "lost")]} onOpen={() => {}} nameOf={() => null} />);
    const line = await lineOf(/Couldn.t load what was said on these deals/);
    st.down = false;
    tryAgain(line);
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load what was said/)).toBeNull());
    expect(st.reads).toBe(2);
  });
  it("calls that were not processed, for the same period", async () => {
    const st = serve({ total: 0, days: 30, calls: [] });
    render(<SkippedCalls />);
    const line = await lineOf(/Couldn.t load the calls that weren.t processed/);
    expect(line.textContent).not.toMatch(/Pick a period/);
    st.down = false;
    tryAgain(line);
    expect(await screen.findByText(/Every phone and video call in the last 30 days was processed/)).toBeTruthy();
  });
});
