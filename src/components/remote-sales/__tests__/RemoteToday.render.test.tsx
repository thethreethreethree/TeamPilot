// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
// Founder edits 2026-12-01 (M2): Today ends with the start-a-call panel and (in Macro Mode) the Macro Mode switch.
vi.mock("@/components/sales-coach/StartSessionPanel", () => ({ StartSessionPanel: () => <button type="button">Start session</button> }));
vi.mock("../RemoteMacroToggle", () => ({ RemoteMacroToggle: () => null }));

import { RemoteToday } from "../RemoteToday";

/**
 * Remote Sales → Today (Macro Mode). Pinned 2026-11-23: a rep with a plan sees it; the blank "Plan my day" form shows
 * ONLY once the day has loaded with no plan — never while loading or after a failed load, where saving it would replace
 * a plan the rep already made.
 */
const DAY = (plan: unknown) => ({
  plan,
  yesterday: { calls: 2, scored: 1, averageScore: 64, outcomes: {} },
  today: { calls: [], todos: [] },
});
const PLAN = { dump: "Call John at 9", items: [{ time: "9:00", what: "Call John" }], needleMovers: ["Close Michelle"], createdAt: "2026-11-23T01:00:00Z" };

const fetchMock = vi.fn();
const respond = (day: unknown) =>
  fetchMock.mockImplementation(async (url: string) => {
    if (String(url).includes("/api/coach/remote/day")) return day === "FAIL" ? { ok: false, json: async () => ({}) } : day === "HANG" ? new Promise(() => {}) : { ok: true, json: async () => day };
    return { ok: true, json: async () => ({ fullName: "Pat Rep" }) };
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

const form = () => screen.queryByRole("button", { name: /plan my day/i });

describe("Today", () => {
  it("shows the rep's plan, with their needle movers", async () => {
    respond(DAY(PLAN));
    render(<RemoteToday />);
    expect(await screen.findByText("Close Michelle")).toBeTruthy();
    expect(screen.getByText("Call John")).toBeTruthy();
    expect(form()).toBeNull();
  });

  it("offers the form once the day has loaded with no plan", async () => {
    respond(DAY(null));
    render(<RemoteToday />);
    expect(await screen.findByRole("button", { name: /plan my day/i })).toBeTruthy();
  });

  it("while loading, no blank form", async () => {
    respond("HANG");
    render(<RemoteToday />);
    expect(await screen.findByText(/loading your day/i)).toBeTruthy();
    expect(form()).toBeNull();
  });

  it("after a failed load, says so — no blank form that would replace an existing plan", async () => {
    respond("FAIL");
    render(<RemoteToday />);
    expect(await screen.findByText(/couldn.t load your plan for today/i)).toBeTruthy();
    expect(form()).toBeNull();
  });
});

describe("founder edits 2026-12-01 (M2): Start session at the bottom of Today", () => {
  it("Today ends with the start-a-call panel; Start Knocking is gone", async () => {
    const { RemoteToday } = await import("../RemoteToday");
    render(<RemoteToday />);
    expect(await screen.findByRole("button", { name: "Start session" })).toBeTruthy(); // the panel is mocked here; its label is "Start Coaching" (StartSessionPanel test)
    expect(screen.queryByText("Start Knocking")).toBeNull();
  });

  it("no separate Yesterday card — its line opens Yesterday's Metrics (team feedback 2026-12-01, V2)", async () => {
    respond({ ...DAY(PLAN), yesterday: { calls: 2, scored: 1, averageScore: 64, outcomes: { sold: 1 } }, yesterdayMetrics: null, nextMeeting: null });
    const { RemoteToday } = await import("../RemoteToday");
    render(<RemoteToday />);
    const metrics = await screen.findByRole("group", { name: "Yesterday's Metrics" });
    expect(metrics.textContent).toMatch(/2 calls, averaging 64 across 1 scored\. Outcomes: 1 sold\./i);
    expect(screen.queryByRole("heading", { name: "Yesterday" })).toBeNull();
  });
  it("Yesterday's Metrics is kept but folded away until opened (Action Mode edits 2026-12-15)", async () => {
    respond({ ...DAY(PLAN), yesterday: { calls: 0, scored: 0, averageScore: null, outcomes: {} }, yesterdayMetrics: null, nextMeeting: null });
    const { RemoteToday } = await import("../RemoteToday");
    render(<RemoteToday />);
    const metrics = (await screen.findByRole("group", { name: "Yesterday's Metrics" })) as HTMLDetailsElement;
    expect(metrics.tagName).toBe("DETAILS");
    expect(metrics.open).toBe(false);
  });
});

/** Phase 20a (Gong F26.3): Today is one list — the day's flow steps sit with its calls and deal to-dos. */
describe("Today's flow steps", () => {
  it("lists each flow step due today, linking to Engage; an overdue one says so", async () => {
    respond({ ...DAY(PLAN), today: { calls: [], todos: [], steps: [
      { enrolmentId: "e1", prospectId: "d1", contactName: "Sam Lee", dealName: "Acme", kind: "call", subject: "Call Sam", dueAt: "2026-11-30T15:00:00Z", overdue: true },
      { enrolmentId: "e2", prospectId: "d2", contactName: null, dealName: "Beta", kind: "email", subject: "Following up, Ana", dueAt: "2026-11-30T16:00:00Z", overdue: false },
    ] } });
    render(<RemoteToday />);
    const call = await screen.findByText("Call Sam");
    expect(call.closest("a")!.getAttribute("href")).toBe("/dashboard/remote-sales/engage");
    expect(screen.getByText(/Sam Lee · overdue/)).toBeTruthy();
    expect(screen.getByText(/· Beta/)).toBeTruthy();
    expect(screen.queryByText(/nothing due today/i)).toBeNull();
  });
  it("a failed step read says so — never 'nothing due today'", async () => {
    respond({ ...DAY(PLAN), today: { calls: [], todos: [], steps: [], stepsFailed: true } });
    render(<RemoteToday />);
    expect(await screen.findByText(/Couldn.t read your flow steps right now/)).toBeTruthy();
    expect(screen.queryByText(/nothing due today/i)).toBeNull();
  });
});

describe("Today: a refresh that fails keeps the day (2026-12-24)", () => {
  const TODO = { prospectId: "p1", name: "Michelle", title: "Send the quote", due: null, overdue: false };

  it("a failed first load offers Try again, which loads the day", async () => {
    let reads = 0;
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/coach/remote/day")) return ++reads === 1 ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => DAY(PLAN) };
      return { ok: true, json: async () => ({}) };
    });
    render(<RemoteToday />);
    await screen.findByText(/couldn.t load your plan for today/i);
    screen.getAllByRole("button", { name: "Try again" })[0]!.click();
    expect(await screen.findByText("Close Michelle")).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: "Try again" })).toHaveLength(0);
  });

  it("saving the plan, then a refresh that fails: the to-dos stay, under a notice", async () => {
    let reads = 0;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (String(url).includes("/api/coach/remote/day")) {
        if (init?.method === "POST") return { ok: true, json: async () => ({ organized: true }) };
        return ++reads === 1 ? { ok: true, json: async () => ({ ...DAY(null), today: { calls: [], todos: [TODO] } }) } : { ok: false, json: async () => ({}) };
      }
      return { ok: true, json: async () => ({}) };
    });
    const { fireEvent } = await import("@testing-library/react");
    render(<RemoteToday />);
    expect(await screen.findByText(/Send the quote/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(screen.getByRole("button", { name: /plan my day/i }));
    expect(await screen.findByText(/last refresh of today did not finish/i)).toBeTruthy();
    expect(screen.getByText(/Send the quote/)).toBeTruthy();
    expect(screen.queryByText(/couldn.t load today.s calls/i)).toBeNull();
  });
});
