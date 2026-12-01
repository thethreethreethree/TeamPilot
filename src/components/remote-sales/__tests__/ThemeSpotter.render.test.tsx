// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
import { ThemeSpotter } from "../ThemeSpotter";

/** Theme Spotter (0424, F14.1): an analysis opens to its themes, each line linking its call; a failed tracker read says so. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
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
  it("a failed tracker read says so in the menu, not an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("/trackers") ? json({}, 500) : json(LIST))));
    render(<ThemeSpotter />);
    expect(await screen.findByText("Couldn't load trackers")).toBeTruthy();
  });
});
