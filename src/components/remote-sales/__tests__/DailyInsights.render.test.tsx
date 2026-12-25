// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Today's insights (C-CI-91): a rep sees nothing; each fact is said with its numbers, period and sample; below the
 * minimum the screen says what is missing instead of a number; hidden calls are said to be left out; a failed read is
 * held behind Try again that only reads and says a second failure; switching the period never shows the older one's
 * words over its numbers.
 */
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
import { DailyInsights } from "../DailyInsights";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const rules = { minRecentCalls: 10, minBaseCalls: 20, minGroupCalls: 10, minRestReps: 2, minBaseline: 20, topRule: "Top performers: the top quarter of reps by average call score in the last 30 days." };
const full = (days = 7) => ({
  days, baseDays: 28, calls: 120, trackersCapped: false,
  trackers: { trends: [{ trackerId: "t1", name: "Pricing", recent: { calls: 12, said: 9, rate: 0.75 }, base: { calls: 40, said: 10, rate: 0.25 }, changePts: 50 }, { trackerId: "t2", name: "Security", recent: { calls: 10, said: 1, rate: 0.1 }, base: { calls: 20, said: 6, rate: 0.3 }, changePts: -20 }], unchanged: 0, withheld: 2, considered: 4 },
  unusual: { baselineCalls: 80, needed: 0, calls: [{ sessionId: "s1", repId: "r1", repName: "Ana Diaz", startedAt: "2026-12-25T10:00:00Z", kinds: ["talked_most"] }], more: 3 },
  top: { topReps: 2, restReps: 6, reason: null, behaviors: [{ key: "talkRatioTime", top: 0.42, rest: 0.61, topCalls: 14, restCalls: 51, diff: -0.19 }] },
  rules,
});
const thin = () => ({
  days: 7, baseDays: 28, calls: 9, trackersCapped: false,
  trackers: { trends: [], unchanged: 0, withheld: 3, considered: 3 },
  unusual: { baselineCalls: 9, needed: 11, calls: [], more: 0 },
  top: { topReps: 0, restReps: 0, reason: "not_enough_scored", behaviors: [] },
  rules,
});
function mount(answers: Array<{ status?: number; body?: unknown; wait?: Promise<void>; slowBody?: Promise<void> }>) {
  const st = { urls: [] as string[] };
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    st.urls.push(u);
    const a = answers.shift() ?? { body: full() };
    if (a.wait) await a.wait;
    // The answer's headers arrive, its body later (a slow body is the window between the two checks).
    if (a.slowBody) { const slow = a.slowBody; return { ok: true, status: 200, json: async () => { await slow; return a.body; } }; }
    return new Response(JSON.stringify(a.body ?? { error: "x" }), { status: a.status ?? 200 });
  }));
  render(<DailyInsights />);
  return st;
}

describe("DailyInsights", () => {
  it("shows nothing to a rep", async () => {
    const st = mount([{ status: 403, body: { error: "Managers only." } }]);
    await act(async () => {});
    expect(st.urls).toHaveLength(1);
    expect(document.body.textContent).toBe("");
  });

  it("says each fact with its numbers, period and sample, and that hidden calls are left out", async () => {
    mount([{ body: full() }]);
    await screen.findByText("Pricing");
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/Pricing: on 9 of 12 calls \(75%\) in the last 7 days, against 10 of 40 \(25%\) in the 28 days before — up 50 points\./);
    expect(text).toMatch(/Security: on 1 of 10 calls \(10%\) .* down 20 points\./);
    expect(text).toMatch(/2 trackers had too few calls to compare and are left out\./);
    expect(text).toMatch(/Ana Diaz, .*: Rep talked more than in 9 of 10 team calls\./);
    expect(screen.getByRole("link", { name: /Ana Diaz/ }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1");
    expect(text).toMatch(/And 3 more calls not listed here\./);
    expect(text).toMatch(/Top performers \(2\).*Everyone else \(6\)/);
    expect(text).toMatch(/Talk ratio42% over 14 calls61% over 51 calls/);
    expect(text).toMatch(/top quarter of reps by average call score/);
    expect(text).toMatch(/Counted from 120 analyzed calls you can open, not judged by AI\. Calls hidden from you are left out\./);
    expect(text).not.toMatch(/because|caused|should/i);
  });

  it("below the minimums says what is missing, never a number", async () => {
    mount([{ body: thin() }]);
    await screen.findByText(/No tracker's mention rate moved/);
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/it needs 10 calls in the last 7 days and 20 in the 28 days before/);
    expect(text).toMatch(/Nothing is called unusual until there are 20 analyzed calls to compare with; 11 more calls needed\./);
    expect(text).toMatch(/Not enough scored calls to name top performers yet\./);
    expect(text).not.toMatch(/%/);
  });

  it("a failed read is held behind Try again, which only reads and says a second failure", async () => {
    const st = mount([{ status: 500 }, { status: 500 }, { body: full() }]);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Couldn't build today's insights\./);
    expect(alert.textContent).not.toMatch(/reload/i);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/It still did not load\./);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await screen.findByText("Pricing");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(st.urls.every((u) => u === "/api/coach/remote/daily-insights?days=7")).toBe(true);
  });

  it("an older answer whose body arrives late never lands over the newer one", async () => {
    let release!: () => void;
    const slowBody = new Promise<void>((r) => { release = r; });
    mount([{ body: full(7), slowBody }, { body: { ...full(1), calls: 7 } }]);
    await act(async () => {});
    await act(async () => { fireEvent.change(screen.getByLabelText("Compare which days"), { target: { value: "1" } }); });
    await screen.findByText(/Counted from 7 analyzed calls/);
    await act(async () => { release(); await slowBody; });
    expect(document.body.textContent).toMatch(/Counted from 7 analyzed calls/);
  });

  it("when the new period's read fails, the numbers still on screen keep their own period's words", async () => {
    mount([{ body: full(7) }, { status: 500 }]);
    await screen.findByText("Pricing");
    await act(async () => { fireEvent.change(screen.getByLabelText("Compare which days"), { target: { value: "1" } }); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't build today's insights\. What is shown is from the last load\./);
    expect(document.body.textContent).toMatch(/in the last 7 days, against/);
    expect(document.body.textContent).not.toMatch(/in the last day/);
  });

  it("trackers that kept the same rate are said so, not called too few", async () => {
    mount([{ body: { ...full(), trackers: { trends: [], unchanged: 2, withheld: 1, considered: 3 } } }]);
    await screen.findByText(/2 trackers with enough calls on both sides kept the same rate\./);
    expect(document.body.textContent).toMatch(/1 tracker had too few calls to compare and is left out\./);
  });

  it("switching the period reads it, and a slower older answer never lands over the newer one", async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    const st = mount([{ body: full(7), wait: slow }, { body: { ...full(1), calls: 7 } }]);
    await act(async () => { fireEvent.change(screen.getByLabelText("Compare which days"), { target: { value: "1" } }); });
    await screen.findByText(/Counted from 7 analyzed calls/);
    await act(async () => { release(); await slow; });
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/Counted from 7 analyzed calls/);
    expect(text).toMatch(/in the last day, against/);
    expect(st.urls).toEqual(["/api/coach/remote/daily-insights?days=7", "/api/coach/remote/daily-insights?days=1"]);
  });
});
