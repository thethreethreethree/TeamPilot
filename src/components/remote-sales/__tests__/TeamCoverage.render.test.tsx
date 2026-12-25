// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TeamCoverage } from "../TeamCoverage";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const SINCE = "2026-10-26T12:00:00.000Z";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TeamCoverage (F10.11)", () => {
  it("each tracker and topic with its share and count, linking to those calls on Search for the period", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      urls.push(u);
      return json({
        days: 30, since: SINCE, calls: 8, enough: true,
        trackers: [{ id: "t1", name: "Pricing", active: true, calls: 6, share: 0.75 }, { id: "t2", name: "Old", active: false, calls: 1, share: 0.125 }],
        topics: [{ topic: "Budget & timing", calls: 2, share: 0.25 }],
      });
    }));
    render(<TeamCoverage />);
    expect((await screen.findByRole("link", { name: "Pricing" })).getAttribute("href")).toBe("/dashboard/remote-sales/search?tracker=t1&from=2026-10-26");
    expect(screen.getByText(/75%/).textContent).toContain("6 of 8");
    expect(screen.getByRole("link", { name: "Old (retired)" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Budget & timing" }).getAttribute("href")).toBe("/dashboard/remote-sales/search?topic=Budget%20%26%20timing&from=2026-10-26");
    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    await waitFor(() => expect(urls).toContain("/api/coach/remote/coverage?days=7"));
  });
  it("too few calls: says so instead of a percentage", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ days: 30, since: SINCE, calls: 3, enough: false, trackers: [], topics: [] })));
    render(<TeamCoverage />);
    expect((await screen.findByText(/Only 3 finished phone or video calls/)).textContent).toContain("Shares appear from 4 calls");
    expect(screen.queryByText(/%/)).toBeNull();
  });
  it("no trackers: points to setting one up", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ days: 30, since: SINCE, calls: 5, enough: true, trackers: [], topics: [] })));
    render(<TeamCoverage />);
    expect((await screen.findByRole("link", { name: "Set one up" })).getAttribute("href")).toBe("/dashboard/remote-sales/trackers");
  });
  it("a rep (403) sees nothing; a failure says so", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({}, 403)));
    const { container } = render(<TeamCoverage />);
    await waitFor(() => expect(container.textContent).toBe(""));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(() => json({}, 500)));
    render(<TeamCoverage />);
    expect(await screen.findByText(/Couldn.t load what the team.s calls cover/)).toBeTruthy();
  });
});

describe("TeamCoverage — minutes per topic (Phase 23, F10.11)", () => {
  it("a timed topic shows its average minutes; the note says how many calls they come from", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({
      days: 30, since: SINCE, calls: 8, enough: true, trackers: [], timedCalls: 5,
      topics: [{ topic: "Pricing", calls: 4, share: 0.5, timed: 3, avgMs: 150_000 }, { topic: "Setup", calls: 2, share: 0.25, timed: 0, avgMs: null }],
    })));
    render(<TeamCoverage />);
    expect((await screen.findByText(/50%/)).textContent).toContain("~2.5 min a call");
    expect(screen.getByText(/25%/).textContent).not.toContain("min");
    expect(screen.getByText(/from the 5 of 8 calls read since topic times began/)).toBeTruthy();
  });
  it("no timed calls yet: says minutes start with new calls, shows none", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ days: 30, since: SINCE, calls: 8, enough: true, trackers: [], timedCalls: 0, topics: [{ topic: "Pricing", calls: 4, share: 0.5, timed: 0, avgMs: null }] })));
    render(<TeamCoverage />);
    expect(await screen.findByText(/Minutes per topic start with calls read from 5 December 2026/)).toBeTruthy();
  });
});

import { minutes } from "../TeamCoverage";
describe("minutes()", () => {
  it("reads naturally", () => {
    expect(minutes(30_000)).toBe("under 1 min");
    expect(minutes(150_000)).toBe("2.5 min");
    expect(minutes(120_000)).toBe("2 min");
    expect(minutes(780_000)).toBe("13 min");
  });
});

describe("TeamCoverage — one rep and the top performers (C-CI-66)", () => {
  it("shows the top performers' minutes beside a topic's, and picking a rep narrows the read and the links", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      urls.push(u);
      return json({
        days: 30, since: SINCE, calls: 8, enough: true, trackers: [], timedCalls: 8,
        topics: [{ topic: "Pricing", calls: 4, share: 0.5, timed: 4, avgMs: 120_000 }],
        reps: [{ id: "r1", name: "Ana" }, { id: "r2", name: "Ben" }],
        top: { reps: 2, topics: [{ topic: "Pricing", timed: 2, avgMs: 300_000 }] },
      });
    }));
    render(<TeamCoverage />);
    const link = await screen.findByRole("link", { name: "Pricing" });
    expect(link.closest("li")!.textContent).toContain("~2 min a call · top performers ~5 min");
    expect(screen.getByText(/Top performers \(2 people\)/)).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Whose calls" }), { target: { value: "r1" } });
    await waitFor(() => expect(urls).toContain("/api/coach/remote/coverage?days=30&rep=r1"));
    await waitFor(() => expect(screen.getByRole("link", { name: "Pricing" }).getAttribute("href")).toBe("/dashboard/remote-sales/search?topic=Pricing&from=2026-10-26&rep=r1"));
  });
});

// C-CI-75: what goes with a sale, said as a pattern.
describe("TeamCoverage — what goes with a sale", () => {
  it("says talk more (green) or less (amber), with the numbers and that it's a pattern", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ days: 30, since: SINCE, calls: 12, enough: true, trackers: [], topics: [], recommendations: [
      { trackerId: "t1", name: "Benefits", direction: "more", soldWith: 0.8, soldWithout: 0.2, withCalls: 6, withoutCalls: 6 },
      { trackerId: "t2", name: "Competition", direction: "less", soldWith: 0.1, soldWithout: 0.5, withCalls: 5, withoutCalls: 7 },
    ] })));
    render(<TeamCoverage />);
    expect((await screen.findByText("Talk more about Benefits.")).className).toContain("emerald");
    expect(screen.getByText("Talk less about Competition.").className).toContain("amber");
    expect(screen.getByText(/sold 80%; without it, 20% \(6 and 6 calls/)).toBeTruthy();
    expect(screen.getByText(/not proof of cause/)).toBeTruthy();
  });
  it("no recommendations, no section", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ days: 30, since: SINCE, calls: 12, enough: true, trackers: [], topics: [], recommendations: [] })));
    render(<TeamCoverage />);
    await screen.findByText("Trackers");
    expect(screen.queryByLabelText("What goes with a sale")).toBeNull();
  });
});
