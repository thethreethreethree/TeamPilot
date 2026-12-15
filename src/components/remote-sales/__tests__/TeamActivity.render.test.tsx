// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/** C-CI-88: the activity feed — each kind in words with its link; a manager can switch to the team; failures are said. */
const role = vi.hoisted(() => ({ manager: false }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => role.manager }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
import { TeamActivity } from "../TeamActivity";

/** Action Mode edits (2026-12-15): the feed is folded away by default and read the first time it is opened. */
const openFeed = () => {
  const box = screen.getByRole("group", { name: "Activity" }) as HTMLDetailsElement;
  box.open = true;
  fireEvent(box, new Event("toggle"));
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  role.manager = false;
});
const ITEMS = [
  { kind: "engage", at: "2026-12-12T12:00:00Z", repId: "u2", prospectId: "p1", name: "Acme", action: "meeting_booked" },
  { kind: "deal", at: "2026-12-12T11:00:00Z", prospectId: "p1", name: "Acme", change: "won", repId: "u2" },
  { kind: "call", at: "2026-12-12T10:00:00Z", repId: "u2", sessionId: "s1", label: "Intro", inProgress: true, outcome: null },
];

describe("TeamActivity", () => {
  it("starts folded and reads nothing until it is opened", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ items: ITEMS, capped: false })));
    vi.stubGlobal("fetch", f);
    render(<TeamActivity />);
    expect((screen.getByRole("group", { name: "Activity" }) as HTMLDetailsElement).open).toBe(false);
    expect(f).not.toHaveBeenCalled();
    openFeed();
    expect(await screen.findByRole("list", { name: "Activity feed" })).toBeTruthy();
  });
  it("lists each kind with its link; In progress marks a call not ended", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: ITEMS, capped: false }))));
    render(<TeamActivity />);
    openFeed();
    const feed = await screen.findByRole("list", { name: "Activity feed" });
    const links = within(feed).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Meeting booked · Acme", "Won · Acme", "Call · IntroIn progress"]);
    expect(links[1]!.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=p1");
    expect(links[2]!.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1");
    expect(screen.queryByRole("group", { name: "Whose activity" })).toBeNull();
  });
  it("a manager switches to the team and sees whose each line is", async () => {
    role.manager = true;
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(u);
      if (u.startsWith("/api/team")) return new Response(JSON.stringify({ members: [{ id: "u2", full_name: "Pat Rep" }] }));
      return new Response(JSON.stringify({ items: ITEMS, capped: true }));
    }));
    render(<TeamActivity />);
    openFeed();
    await screen.findByRole("list", { name: "Activity feed" });
    fireEvent.click(screen.getByRole("button", { name: "Team" }));
    expect(await screen.findByText(/Pat Rep · Won · Acme/)).toBeTruthy();
    expect(urls.some((u) => u.includes("scope=team"))).toBe(true);
    expect(screen.getByText(/Showing the latest 3/)).toBeTruthy();
  });
  it("a failed read says so; an empty week says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<TeamActivity />);
    openFeed();
    expect(await screen.findByText(/Couldn.t load the activity/)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], capped: false }))));
    render(<TeamActivity />);
    openFeed();
    expect(await screen.findByText(/No calls, deal changes or flow steps/)).toBeTruthy();
  });
});
