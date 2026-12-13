// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TrackerReview } from "../TrackerReview";

/** The Review hits panel (0483, C-CI-53). Pinned: each hit with Right / Wrong, its verdict pressed; marking posts and reloads; errors said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const body = { accuracy: { reviewed: 1, right: 1, wrong: 0, rate: null }, hits: [{ id: 11, sessionId: "s1", atMs: 5000, speaker: "customer", matched: "anyone else", at: "2026-12-12T10:00:00Z", verdict: "right" }] };

describe("TrackerReview", () => {
  it("shows the hit, its verdict, and posts a new mark", async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === "POST" ? { ok: true } : body)));
    vi.stubGlobal("fetch", f);
    render(<TrackerReview trackerId="t1" />);
    expect(await screen.findByText(/1 of 5 hits reviewed/)).toBeTruthy();
    expect(screen.getByText(/anyone else/).closest("a")?.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1?t=5");
    expect(screen.getByRole("button", { name: "Right" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Wrong" }));
    await waitFor(() => expect(f.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === "POST" && String((i as RequestInit).body) === JSON.stringify({ hitId: 11, verdict: "wrong" }))).toBe(true));
  });
  it("a refused read is said", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Only a manager can review a tracker's hits." }), { status: 403 })));
    render(<TrackerReview trackerId="t1" />);
    expect(await screen.findByText(/Only a manager can review/)).toBeTruthy();
  });
});
