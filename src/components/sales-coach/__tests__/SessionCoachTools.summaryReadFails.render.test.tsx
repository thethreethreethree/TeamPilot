// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";

/**
 * Review 2026-12-15: opening Summarize reads the stored summary first and generates (a paid run) only when none is
 * stored. A FAILED read fell through to generate, paying for a summary that may already exist. It now says it
 * couldn't load, and Try again re-reads.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("Summarize when the stored summary can't be read", () => {
  it("says so and never generates; Try again re-reads", async () => {
    let readOk = false;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/summarize") && init?.method === "POST") return new Response(JSON.stringify({ summary: "paid" }));
      if (String(url).endsWith("/summarize"))
        return readOk ? new Response(JSON.stringify({ summary: "Stored summary.", moments: [], pivot: null, intel: null })) : new Response("{}", { status: 503 });
      return new Response(JSON.stringify({ available: true, chats: [] }));
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
    expect(await screen.findByText(/Couldn.t load the summary/)).toBeTruthy();
    expect(f.mock.calls.some((c) => String(c[0]).endsWith("/summarize") && (c[1] as RequestInit | undefined)?.method === "POST")).toBe(false);
    readOk = true;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Stored summary.")).toBeTruthy();
    expect(f.mock.calls.some((c) => String(c[0]).endsWith("/summarize") && (c[1] as RequestInit | undefined)?.method === "POST")).toBe(false);
  });
});
