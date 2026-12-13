// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { UpcomingCalls } from "../UpcomingCalls";

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const week = (booked: Array<{ day: string; name: string; repId?: string; time?: string | null }>) => ({
  days: booked.map((b) => ({ day: b.day, held: [], booked: [{ prospectId: `p-${b.name}`, repId: b.repId ?? "r1", name: b.name, organization: "Acme", time: b.time ?? null }] })),
});
let urls: string[];
beforeEach(() => { urls = []; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("UpcomingCalls (C-CI-87)", () => {
  it("lists booked calls from today on, from this week and next, each opening its deal; a past day is left out", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith("/api/team")) return new Response(JSON.stringify({ members: [{ id: "r2", full_name: "Bo" }] }));
      n += 1;
      return new Response(JSON.stringify(n === 1 ? week([{ day: day(-1), name: "Yesterday" }, { day: day(0), name: "Today", time: "14:30" }]) : week([{ day: day(8), name: "Later", repId: "r2" }])));
    }));
    render(<UpcomingCalls team />);
    const box = screen.getByRole("region", { name: "Upcoming calls" });
    expect(await within(box).findByRole("link", { name: "Today" })).toBeTruthy();
    expect(within(box).getByRole("link", { name: "Later" }).getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=p-Later");
    expect(within(box).queryByRole("link", { name: "Yesterday" })).toBeNull();
    expect(urls.filter((u) => u.startsWith("/api/coach/remote/calendar")).every((u) => u.includes("scope=team"))).toBe(true);
    expect(await within(box).findByText(/· Bo$/)).toBeTruthy();
  });

  it("a rep reads their own; none booked says so; a failed read says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { urls.push(url); return new Response(JSON.stringify({ days: [] })); }));
    render(<UpcomingCalls team={false} />);
    expect(await screen.findByText(/No calls booked through next week/)).toBeTruthy();
    expect(urls.every((u) => u.includes("scope=mine"))).toBe(true);
    expect(urls.some((u) => u.startsWith("/api/team"))).toBe(false);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<UpcomingCalls team={false} />);
    expect(await screen.findByText(/Couldn.t load the booked calls/)).toBeTruthy();
  });
});
