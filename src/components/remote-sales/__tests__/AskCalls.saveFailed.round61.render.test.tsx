// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AskCalls } from "../AskCalls";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

/**
 * Review round 61 (cross-exam proof copied in): askCoach's save is best-effort, so the route can answer 200 with an
 * answer saved nowhere. AskCalls now marks a plain Ask whose route says saved: false or names no chat, so the
 * automatic update waits; a saved answer is not marked.
 */
afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const calls = Array.from({ length: 3 }, (_, i) => ({ sessionId: `s${i}`, label: `Call ${i}` }));
const askWith = async (out: Record<string, unknown>) => {
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ answer: "They want March.", citations: [], ...out }));
    return new Response(JSON.stringify({ chats: [], agents: [] }));
  }));
  render(<AskCalls title="Ask" calls={calls} starters={["When?"]} />);
  fireEvent.click(screen.getByRole("button", { name: "When?" }));
  await screen.findByText(/They want March/);
};

describe("AskCalls — a plain Ask the server could not save", () => {
  it("is marked while shown when the route says chatId: null (cx61 proof)", async () => {
    await askWith({ chatId: null });
    expect(hasUnsentTyping()).toBe(true);
  });
  it("is marked when the chat was made but its turns were not saved (saved: false)", async () => {
    await askWith({ chatId: "ch1", saved: false });
    expect(hasUnsentTyping()).toBe(true);
  });
  it("is not marked when the route saved it", async () => {
    await askWith({ chatId: "ch1", saved: true });
    expect(hasUnsentTyping()).toBe(false);
  });
  it("a switched-off reply (no answer) is not marked (supervisor round 62)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ answer: null, suppressed: true }));
      return new Response(JSON.stringify({ chats: [], agents: [] }));
    }));
    render(<AskCalls title="Ask" calls={calls} starters={["When?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "When?" }));
    await screen.findByText(/isn't answering on this account/);
    expect(hasUnsentTyping()).toBe(false);
  });
});
