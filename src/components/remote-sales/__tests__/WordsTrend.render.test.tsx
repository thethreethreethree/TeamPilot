// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { WordsTrend } from "../WordsTrend";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("WordsTrend (C-CI-90)", () => {
  it("loads only on a click, then shows each week's share with its counts; an empty week is a dash", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ weeks: [{ week: "2026-11-30", calls: 0, matched: 0, share: null }, { week: "2026-12-07", calls: 4, matched: 1, share: 0.25 }] }));
    }));
    render(<WordsTrend q="price" saidBy="customer" />);
    expect(urls).toEqual([]);
    expect(screen.getByText(/Trend: “price” by the customer/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show trend" }));
    const list = await screen.findByRole("list", { name: "Share of calls by week" });
    expect(urls[0]).toBe("/api/coach/remote/search/trend?q=price&weeks=12&saidBy=customer");
    expect(within(list).getAllByRole("listitem")[0]!.textContent).toContain("— no calls");
    expect(within(list).getAllByRole("listitem")[1]!.textContent).toContain("25% · 1/4");
    expect(screen.getByText(/Said on 1 of 4 calls \(25%\) over 2 weeks/)).toBeTruthy();
  });
  it("says the route's reason when it refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Too many calls or matching lines to count in that window. Pick fewer weeks or more specific words." }), { status: 413 })));
    render(<WordsTrend q="the" saidBy="all" />);
    fireEvent.click(screen.getByRole("button", { name: "Show trend" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/fewer weeks/);
  });
});
