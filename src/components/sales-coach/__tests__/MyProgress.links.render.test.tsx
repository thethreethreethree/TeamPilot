// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => <a href={href} className={className}>{children}</a> }));
import { MyProgress } from "../MyProgress";

// On the Remote Sales scoreboard a rep's own progress links to Remote Sales pages: Profile for the full view and the
// call's own page; the door arena and After-Pitch are in-person (supervisor 2026-12-24). Sales Coach is unchanged.
const body = { rows: [{ session_id: "s1", points: 40, band: null, created_at: "2026-12-20T10:00:00Z" }], total: 40, avg: 40, sessions: 1 };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const load = () => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => body })));
const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

describe("MyProgress links", () => {
  it("Remote Sales: Profile and the call's Remote Sales page", async () => {
    load();
    render(<MyProgress module="remote_sales" />);
    await screen.findByText("Your progress");
    expect(hrefs()).toEqual(["/dashboard/remote-sales/profile", "/dashboard/remote-sales/calls/s1"]);
  });
  it("Sales Coach: the arena and the After-Pitch page, as before", async () => {
    load();
    render(<MyProgress />);
    await screen.findByText("Your progress");
    expect(hrefs()).toEqual(["/dashboard/sales-coach/my-progress", "/dashboard/sales-coach/s1/after-pitch"]);
  });
});
