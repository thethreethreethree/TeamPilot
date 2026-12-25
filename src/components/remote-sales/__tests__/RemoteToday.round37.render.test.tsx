// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/sales-coach/StartSessionPanel", () => ({ StartSessionPanel: () => null }));
vi.mock("../RemoteMacroToggle", () => ({ RemoteMacroToggle: () => null }));
vi.mock("../RepRoutine", () => ({ RepRoutine: () => null }));

import { RemoteToday } from "../RemoteToday";

/**
 * Cross-exam round 37 on Plan my day:
 *  · D8: a re-read that a newer read took over said "today could not be read again".
 *  · D12: a 200 cut off before its body said "it couldn't be organized".
 *  · A same-tick double click must send one save.
 */
const SUGGESTION = { key: "book_meeting:p1:2026-12-10", kind: "book_meeting", prospectId: "p1", dealName: "Acme", title: "Book the next meeting with Acme", why: "No meeting booked.", callDay: "2026-12-10", expires: "2999-12-17" };
const DAY = { plan: null, yesterday: { calls: 0, scored: 0, averageScore: null, outcomes: {} }, today: { calls: [], todos: [], suggestions: [SUGGESTION] } };
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const button = () => screen.getByRole("button", { name: /plan my day/i }) as HTMLButtonElement;

describe("Plan my day, round 37", () => {
  it("a re-read taken over by a newer read uses the newer read's answer", async () => {
    let posted = false;
    let readsAfter = 0;
    let releaseFirst: () => void = () => {};
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      const u = String(url);
      if (u.includes("/api/coach/remote/day")) {
        if (init?.method === "POST") {
          posted = true;
          throw new TypeError("Failed to fetch");
        }
        if (posted && readsAfter++ === 0) await new Promise<void>((r) => { releaseFirst = r; });
        return { ok: true, json: async () => DAY };
      }
      if (u.includes("/api/coach/remote/prospects/")) return new Response(JSON.stringify({ ok: true }));
      return { ok: true, json: async () => ({}) };
    });
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    await waitFor(() => expect(readsAfter).toBe(1));
    // Adding a suggested to-do reads the day again while the re-read is out: that newer read takes over.
    fireEvent.click(screen.getByRole("button", { name: "Add as to-do" }));
    await waitFor(() => expect(readsAfter).toBe(2));
    releaseFirst();
    expect((await screen.findByText(/your plan may have been saved/)).textContent).toMatch(/Check your plan for today/);
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });

  it("a 200 cut off before its body does not say it couldn't be organized", async () => {
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (String(url).includes("/api/coach/remote/day")) {
        if (init?.method === "POST") return new Response("", { status: 200 });
        return { ok: true, json: async () => DAY };
      }
      return { ok: true, json: async () => ({}) };
    });
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/coach/remote/day")).length).toBeGreaterThanOrEqual(3));
    expect(screen.queryByText(/couldn't be organized/)).toBeNull();
  });

  it("an answer saying it was not organized still says so", async () => {
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (String(url).includes("/api/coach/remote/day")) {
        if (init?.method === "POST") return new Response(JSON.stringify({ organized: false }), { status: 200 });
        return { ok: true, json: async () => DAY };
      }
      return { ok: true, json: async () => ({}) };
    });
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    expect(await screen.findByText(/it couldn't be organized this time/)).toBeTruthy();
  });

  it("two presses in the same tick send one save", async () => {
    let posts = 0;
    fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (String(url).includes("/api/coach/remote/day")) {
        if (init?.method === "POST") {
          posts += 1;
          return new Promise(() => {});
        }
        return { ok: true, json: async () => DAY };
      }
      return { ok: true, json: async () => ({}) };
    });
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    const b = button();
    act(() => {
      b.click();
      b.click();
    });
    expect(posts).toBe(1);
  });
});
