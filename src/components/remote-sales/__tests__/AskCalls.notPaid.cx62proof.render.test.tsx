// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AskCalls } from "../AskCalls";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const calls = Array.from({ length: 3 }, (_, i) => ({ sessionId: `s${i}`, label: `Call ${i}` }));
const askWith = async (out: Record<string, unknown>, shown: RegExp) => {
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify(out));
    return new Response(JSON.stringify({ chats: [], agents: [] }));
  }));
  render(<AskCalls title="Ask" calls={calls} starters={["When?"]} />);
  fireEvent.click(screen.getByRole("button", { name: "When?" }));
  await screen.findByText(shown);
};

describe("cx62: AskCalls marks only a paid answer saved nowhere", () => {
  it("a suppressed answer (no AI run, nothing paid) does not hold the update", async () => {
    // route: `if (r.suppressed) return { answer: null, suppressed: true }` — no chatId, no saved
    await askWith({ answer: null, suppressed: true }, /isn't answering on this account/);
    expect(hasUnsentTyping()).toBe(false);
  });
  it("askCoach's canned no-transcript line (no AI run; route says saved: true, chatId: null) does not hold the update", async () => {
    await askWith({ answer: "There's no transcript on these calls yet, so I can't coach from them.", chatId: null, citations: [], recordIncluded: true, saved: true }, /no transcript on these calls/);
    expect(hasUnsentTyping()).toBe(false);
  });
});

describe("cx62: an unsaved Ask answer saved as a document", () => {
  it("no longer holds the update once Save as document has kept it", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (u === "/api/coach/remote/documents" && init?.method === "POST") return new Response(JSON.stringify({ ok: true, id: "doc1" }));
      if (u === "/api/coach/remote/documents") return new Response(JSON.stringify({ documents: [] }));
      if (init?.method === "POST") return new Response(JSON.stringify({ answer: "They want March.", citations: [], chatId: "ch1", saved: false }));
      return new Response(JSON.stringify({ chats: [], agents: [] }));
    }));
    render(<AskCalls title="Ask" calls={calls} starters={["When?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "When?" }));
    await screen.findByText(/They want March/);
    expect(hasUnsentTyping()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save as document" }));
    await screen.findByText(/Saved\./);
    // The mark is cleared by an effect after the "Saved." render, which the save's resolution does not flush at once.
    await waitFor(() => expect(hasUnsentTyping()).toBe(false));
  });
});
