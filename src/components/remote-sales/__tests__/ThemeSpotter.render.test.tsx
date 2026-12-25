// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ThemeSpotter } from "../ThemeSpotter";

/** Theme Spotter (0424, F14.1): an analysis opens to its themes, each line linking its call; a failed tracker read says so. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const LIST = { available: true, remaining: 19, analyses: [{ id: "a1", question: "Why do they hesitate?", days: 90, calls: 12, status: "done", createdAt: "2026-12-01" }, { id: "a2", question: "Who decides?", days: 30, calls: 4, status: "running", createdAt: "2026-12-01" }] };
const ONE = { analysis: { status: "done" }, themes: [{ title: "Price", summary: "Customers find it costly.", quotes: [{ sessionId: "s1", seq: 4, text: "it is too expensive", label: "Acme" }], subthemes: [{ title: "Cheaper elsewhere", quotes: [] }] }] };

describe("ThemeSpotter", () => {
  it("lists analyses with their status; opening one shows themes, sub-themes and lines that open the call", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("?id=") ? json(ONE) : url.includes("/trackers") ? json({ trackers: [] }) : json(LIST))));
    render(<ThemeSpotter />);
    expect(await screen.findByText("19 analyses left this month.")).toBeTruthy();
    expect(screen.getByText(/4 calls · last 30 days · Reading…/)).toBeTruthy();
    fireEvent.click(screen.getByText("Why do they hesitate?"));
    expect(await screen.findByText("Customers find it costly.")).toBeTruthy();
    expect(screen.getByText("Cheaper elsewhere")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Acme" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1");
  });
  it("C-CS-03: a theme says how many calls and accounts it came up on; with no count, nothing is claimed", async () => {
    const counted = { analysis: { status: "done", calls: 12, accounts: 5 }, themes: [{ ...ONE.themes[0], calls: 3, accounts: 2 }, { title: "Timing", summary: "Not now.", quotes: [], subthemes: [], calls: null, accounts: null }] };
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("?id=") ? json(counted) : url.includes("/trackers") ? json({ trackers: [] }) : json(LIST))));
    render(<ThemeSpotter />);
    fireEvent.click(await screen.findByText("Why do they hesitate?"));
    expect((await screen.findByText(/Came up on/)).textContent).toBe("Came up on 3 of 12 calls (25%) · 2 of 5 accounts");
    expect(screen.getAllByText(/Came up on/)).toHaveLength(1);
  });
  it("C-CI-52: a theme says how many open deals it came up on, before it is tracked; unknown deals claim nothing", async () => {
    const counted = { analysis: { status: "done", calls: 12, accounts: 5, openDeals: 8 }, themes: [{ ...ONE.themes[0], calls: 3, accounts: 2, openDeals: 2 }] };
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("?id=") ? json(counted) : url.includes("/trackers") ? json({ trackers: [] }) : json(LIST))));
    render(<ThemeSpotter />);
    fireEvent.click(await screen.findByText("Why do they hesitate?"));
    expect((await screen.findByText(/Came up on/)).textContent).toBe("Came up on 3 of 12 calls (25%) · 2 of 5 accounts · on 2 of 8 open deals (25%)");
    cleanup();
    const unknown = { analysis: { status: "done", calls: 12, accounts: 5, openDeals: null }, themes: [{ ...ONE.themes[0], calls: 3, accounts: 2, openDeals: null }] };
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("?id=") ? json(unknown) : url.includes("/trackers") ? json({ trackers: [] }) : json(LIST))));
    render(<ThemeSpotter />);
    fireEvent.click(await screen.findByText("Why do they hesitate?"));
    expect((await screen.findByText(/Came up on/)).textContent).not.toContain("open deals");
  });
  it("a failed tracker read says so in the menu, not an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("/trackers") ? json({}, 500) : json(LIST))));
    render(<ThemeSpotter />);
    expect(await screen.findByText("Couldn't load trackers")).toBeTruthy();
  });
  it("Track this theme saves a customer-side smart tracker from the theme's own words, then links to Trackers (F14.4)", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ id: "t1", backfilling: 10 }, 201);
      }
      return url.includes("?id=") ? json(ONE) : url.includes("/trackers") ? json({ trackers: [] }) : json(LIST);
    }));
    render(<ThemeSpotter />);
    fireEvent.click(await screen.findByText("Why do they hesitate?"));
    fireEvent.click(await screen.findByText("Track this theme"));
    expect((screen.getByLabelText("Tracker name") as HTMLInputElement).value).toBe("Price");
    // Examples come from the summary and sub-themes — never the customer's line "it is too expensive".
    expect((screen.getByLabelText("Example sentences, one per line") as HTMLTextAreaElement).value).toBe("Customers find it costly.\nCheaper elsewhere");
    fireEvent.click(screen.getByText("Start tracking"));
    expect(await screen.findByText(/Tracking “Price” on new calls — reading your last 10 calls/)).toBeTruthy();
    expect(posts).toEqual([{ name: "Price", phrases: ["Customers find it costly.", "Cheaper elsewhere"], side: "customer", kind: "smart" }]);
    expect(screen.getByRole("link", { name: "See it in Trackers" }).getAttribute("href")).toBe("/dashboard/remote-sales/trackers");
  });
  it("a refused save (the smart-tracker cap) shows the route's reason and keeps the form", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) =>
      init?.method === "POST" ? json({ error: "Your company has 10 smart trackers on — switch one off to add another." }, 409)
        : url.includes("?id=") ? json(ONE) : url.includes("/trackers") ? json({ trackers: [] }) : json(LIST)));
    render(<ThemeSpotter />);
    fireEvent.click(await screen.findByText("Why do they hesitate?"));
    fireEvent.click(await screen.findByText("Track this theme"));
    fireEvent.click(screen.getByText("Start tracking"));
    expect(await screen.findByText(/10 smart trackers on/)).toBeTruthy();
    expect(screen.getByText("Start tracking")).toBeTruthy();
  });
  it("a refresh that fails after starting a run keeps the list on screen and says it may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.includes("/trackers")) return json({ trackers: [] });
      if (init?.method === "POST") return json({ id: "a3", calls: 7 });
      reads += 1;
      return reads === 1 ? json(LIST) : json({}, 500);
    }));
    render(<ThemeSpotter />);
    expect(await screen.findByText("Why do they hesitate?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "What stalls deals?" } });
    fireEvent.click(screen.getByRole("button", { name: "Find themes" }));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.getByText("Why do they hesitate?")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load Theme Spotter/)).toBeNull();
  });
});
