// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { FeatureRequests } from "../FeatureRequests";

/** The Market page's feature-request list: groups, moment links, the year toggle, and a failed read shown. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("FeatureRequests", () => {
  it("lists groups with links to the moments and refetches for a year", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      urls.push(url);
      return json({ available: true, days: 90, erased: 1, groups: [{ title: "Spanish menu", calls: 2, count: 3, moments: [{ sessionId: "c1", seq: 4, atMs: 65000, createdAt: "2026-12-01T10:00:00Z" }] }] });
    }));
    render(<FeatureRequests />);
    fireEvent.click(await screen.findByRole("button", { name: /Spanish menu/ }));
    expect(screen.getByText(/2 calls · 3 times/)).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/dashboard/remote-sales/calls/c1?t=65");
    expect(screen.getByText(/1 erased on a customer's request/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "A year" }));
    await screen.findByRole("button", { name: /Spanish menu/ });
    expect(urls.at(-1)).toContain("days=365");
  });

  it("a failed read says so", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({}, 500)));
    render(<FeatureRequests />);
    expect(await screen.findByText(/Couldn't load feature requests/)).toBeTruthy();
  });

  it("before the table exists it renders nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ available: false })));
    const { container } = render(<FeatureRequests />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
});
