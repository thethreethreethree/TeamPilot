// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, act, waitFor } from "@testing-library/react";
import { SupportAnswersBadge, SupportWaitingBadge } from "../SupportBadges";
import { markAnswerSeen } from "@/lib/support/supportWaiting";

/** The sidebar's support counts (C-COM-14 notifications, 2026-12-26): nothing at zero or on a failed read. */
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (j: unknown, status = 200) => vi.fn(async (_url: string) => new Response(JSON.stringify(j), { status }));

describe("SupportWaitingBadge", () => {
  it("shows how many wait, and says at least when the inbox was capped", async () => {
    vi.stubGlobal("fetch", json({ waiting: 3, atLeast: false }));
    const { unmount } = render(<SupportWaitingBadge refreshKey="/a" />);
    expect((await screen.findByLabelText("3 support requests waiting for an answer")).textContent).toBe("3");
    unmount();
    vi.stubGlobal("fetch", json({ waiting: 500, atLeast: true }));
    render(<SupportWaitingBadge refreshKey="/a" />);
    expect((await screen.findByLabelText("At least 500 support requests waiting for an answer")).textContent).toBe("500+");
  });
  it("nothing at zero, and nothing (never a zero) when the count could not be read", async () => {
    const f = json({ waiting: 0, atLeast: false });
    vi.stubGlobal("fetch", f);
    const { container, unmount } = render(<SupportWaitingBadge refreshKey="/a" />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(container.textContent).toBe("");
    unmount();
    const g = json({ error: "x" }, 500);
    vi.stubGlobal("fetch", g);
    const r = render(<SupportWaitingBadge refreshKey="/a" />);
    await waitFor(() => expect(g).toHaveBeenCalled());
    expect(r.container.textContent).toBe("");
  });
  it("reads again when the page changes", async () => {
    const f = json({ waiting: 1, atLeast: false });
    vi.stubGlobal("fetch", f);
    const { rerender } = render(<SupportWaitingBadge refreshKey="/a" />);
    await screen.findByText("1");
    rerender(<SupportWaitingBadge refreshKey="/b" />);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    expect(f.mock.calls[0]![0]).toBe("/api/admin/support/waiting");
  });
});

describe("SupportAnswersBadge", () => {
  const answers = { answers: [{ feedbackId: "f1", at: "2026-12-26T03:00:00Z" }, { feedbackId: "f2", at: "2026-12-26T04:00:00Z" }] };
  it("counts answers not opened yet, and drops as soon as a thread is opened on this page", async () => {
    vi.stubGlobal("fetch", json(answers));
    render(<SupportAnswersBadge refreshKey="/dashboard/feedback" />);
    expect((await screen.findByLabelText("EloState support answered 2 reports of yours you haven't opened on this device")).textContent).toBe("2");
    act(() => markAnswerSeen("f1", "2026-12-26T03:00:00Z"));
    expect(screen.getByLabelText("EloState support answered 1 report of yours you haven't opened on this device")).toBeTruthy();
    act(() => markAnswerSeen("f2", "2026-12-26T04:00:00Z"));
    expect(screen.queryByText("1")).toBeNull();
  });
  it("nothing when the answers could not be read", async () => {
    const f = json({ error: "x" }, 500);
    vi.stubGlobal("fetch", f);
    const { container } = render(<SupportAnswersBadge refreshKey="/a" />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(container.textContent).toBe("");
    expect(f.mock.calls[0]![0]).toBe("/api/feedback/support-answers");
  });
});

describe("Sidebar mounts both counts on their own items", () => {
  it("Support requests carries the waiting count and My feedback the answers count", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/layout/Sidebar.tsx", "utf8");
    expect(src).toContain('{item.href === "/dashboard/admin/support" && <SupportWaitingBadge refreshKey={pathname} />}');
    expect(src).toContain('{item.href === "/dashboard/feedback" && <SupportAnswersBadge refreshKey={pathname} />}');
  });
});
