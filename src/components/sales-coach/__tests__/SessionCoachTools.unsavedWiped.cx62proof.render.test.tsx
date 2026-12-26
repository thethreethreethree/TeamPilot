// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("cx62: an Ask answer saved nowhere on a call", () => {
  it("is not wiped from the screen when a later lost follow-up is found in the saved chat", async () => {
    let posts = 0;
    let chats: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        posts += 1;
        // First answer: the chat row was made but its turns were not saved.
        if (posts === 1) return new Response(JSON.stringify({ answer: "Name the price earlier.", chatId: "c1", citations: [], saved: false }));
        // The follow-up: the server answered and saved it, but the response was lost.
        chats = [{ id: "c1", title: "How did I handle price?", turns: [
          { role: "user", content: "And the close?", citations: [] },
          { role: "coach", content: "Ask for the date.", citations: [] },
        ] }];
        throw new TypeError("network");
      }
      return new Response(JSON.stringify({ available: true, chats }));
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "How did I handle price?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText(/Name the price earlier/);
    expect(hasUnsentTyping()).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "And the close?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText(/Ask for the date/);
    // The first answer was paid for and is saved nowhere: it must still be on screen and still marked.
    await waitFor(() => expect(screen.queryByText(/Name the price earlier/)).not.toBeNull());
    expect(hasUnsentTyping()).toBe(true);
    // With the question it answers (cross-exam round 63, mutation M30): an answer kept without its question reads as the
    // answer to whatever turn is above it.
    const coach = screen.getByText(/Name the price earlier/);
    const before = coach.closest("li, div")?.previousElementSibling?.textContent ?? "";
    expect(before).toMatch(/How did I handle price\?/);
  });
  it("the canned no-transcript line (no AI run) does not hold the update", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) return new Response(JSON.stringify({ answer: "There's no transcript on these calls yet, so I can't coach from them.", chatId: null, citations: [], saved: true }));
      return new Response(JSON.stringify({ available: true, chats: [] }));
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "How did I handle price?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText(/no transcript on these calls/);
    expect(hasUnsentTyping()).toBe(false);
  });
  it("a switched-off reply (no answer, nothing paid) does not hold the update (review round 62)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) return new Response(JSON.stringify({ answer: null, suppressed: true, citations: [] }));
      return new Response(JSON.stringify({ available: true, chats: [] }));
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "How did I handle price?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText(/The coach isn't answering on this account right now/);
    expect(hasUnsentTyping()).toBe(false);
  });
});
