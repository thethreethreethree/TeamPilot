// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";

/** A follow-up typed while the coach answered was wiped when the answer came (sweep 2026-12-25). */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("Ask coach: what was typed while it answered", () => {
  it("keeps a follow-up typed during the answer, and clears a box still holding the question asked", async () => {
    let release = () => {};
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        await new Promise<void>((r) => { release = r; });
        return new Response(JSON.stringify({ answer: "Name the price earlier.", chatId: "c1", citations: [] }));
      }
      return new Response(JSON.stringify({ available: true, chats: [] }));
    }));
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "How did I handle price?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    fireEvent.change(box(), { target: { value: "And the close?" } });
    await act(async () => { release(); });
    expect(await screen.findByText(/Name the price earlier/)).toBeTruthy();
    expect(box().value).toBe("And the close?");

    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await act(async () => { release(); });
    await screen.findByText("You: And the close?");
    expect(box().value).toBe("");
  });
});
