// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { FeatureRequests } from "../FeatureRequests";

/** The Market page's feature-request list: groups, moment links, the year toggle, and a failed read shown. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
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

  it("a failed read offers Try again, which loads the list", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(() => (fail ? json({}, 500) : json({ available: true, days: 90, erased: 0, groups: [{ title: "Spanish menu", calls: 1, count: 1, moments: [] }] }))));
    render(<FeatureRequests />);
    await screen.findByText(/Couldn't load feature requests/);
    expect(screen.queryByRole("button", { name: "Show 90 days" })).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Spanish menu/ })).toBeTruthy();
  });

  it("a failed switch to a year can go back to 90 days", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      urls.push(url);
      if (url.includes("days=365")) return json({}, 504);
      return json({ available: true, days: 90, erased: 0, groups: [{ title: "Spanish menu", calls: 1, count: 1, moments: [] }] });
    }));
    render(<FeatureRequests />);
    fireEvent.click(await screen.findByRole("button", { name: "A year" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show 90 days" }));
    expect(await screen.findByRole("button", { name: /Spanish menu/ })).toBeTruthy();
    expect(urls.at(-1)).toContain("days=90");
  });

  it("possible requests that fail to load offer Try again, which loads them", async () => {
    let failSuggested = true;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.includes("/suggested")) {
        return failSuggested ? json({}, 500) : json({ available: true, calls: 3, more: false, suggestions: [
          { sessionId: "c9", seq: 7, t: 95, text: "Does it integrate with Salesforce?", category: "capability", label: "Acme", startedAt: "2026-12-15T10:00:00Z" },
        ] });
      }
      return json({ available: true, days: 90, erased: 0, groups: [] });
    }));
    render(<FeatureRequests />);
    fireEvent.click(await screen.findByRole("button", { name: "Possible requests not flagged yet" }));
    await screen.findByText(/Couldn't look for possible requests/);
    failSuggested = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findByRole("list", { name: "Possible feature requests" })).textContent).toContain("Does it integrate with Salesforce?");
  });

  it("before the table exists it renders nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ available: false })));
    const { container } = render(<FeatureRequests />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
  it("C-CS-06: lists possible requests when opened, files one in the person's words, and refreshes the list in place", async () => {
    const calls: Array<{ url: string; body?: unknown }> = [];
    let filedYet = false;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes("/suggested")) return json({ available: true, calls: 12, more: false, suggestions: [
        { sessionId: "c9", seq: 7, t: 95, text: "Does it integrate with Salesforce?", category: "capability", label: "Acme", startedAt: "2026-12-15T10:00:00Z" },
      ] });
      if (url.includes("/c9/feature-requests")) { filedYet = true; return json({ ok: true }); }
      return json({ available: true, days: 90, erased: 0, groups: filedYet ? [{ title: "Salesforce", calls: 1, count: 1, moments: [] }] : [] });
    }));
    render(<FeatureRequests />);
    const fold = await screen.findByRole("button", { name: "Possible requests not flagged yet" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(calls.some((c) => c.url.includes("/suggested"))).toBe(false);
    fireEvent.click(fold);
    const list = await screen.findByRole("list", { name: "Possible feature requests" });
    expect(list.textContent).toContain("Does it integrate with Salesforce?");
    expect(list.textContent).toContain("Asked if it can");
    expect(screen.getByRole("link", { name: /Acme/ }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/c9?t=95");
    fireEvent.click(screen.getByRole("button", { name: "File as a request" }));
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Write what they asked for.");
    fireEvent.change(screen.getByLabelText("What they asked for"), { target: { value: "Salesforce" } });
    fireEvent.click(screen.getByRole("button", { name: "File" }));
    await screen.findByRole("button", { name: /Salesforce/ });
    expect(calls.find((c) => c.url.includes("/c9/feature-requests"))?.body).toEqual({ seq: 7, atMs: 95000, title: "Salesforce" });
    await waitFor(() => expect(screen.queryByRole("list", { name: "Possible feature requests" })).toBeNull());
    expect(screen.getByText(/No unflagged asks in the last 12 calls/)).toBeTruthy();
  });
});
