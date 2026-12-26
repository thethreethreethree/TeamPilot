// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Ask Coach saves nothing (sweep 2026-12-26): a dropped connection is a reply that did not come back, said as such and
 * announced, never "Couldn't reach the server" (untrue when the request got there). The follow-up question goes back
 * in the box.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
import { AskCoachCarePanel } from "../ConversationsApp";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Ask Coach: no answer", () => {
  it("the grade says no reply came back", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<AskCoachCarePanel conversationId="c1" draft="Thanks for waiting." onAcceptRevision={vi.fn()} onClose={vi.fn()} />);
    const line = await screen.findByRole("alert", undefined, { timeout: 2000 });
    expect(line.textContent).toBe("The server did not answer, so no reply came back.");
  });

  it("a follow-up says no reply came back and puts the question back", async () => {
    let first = true;
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (first) {
        first = false;
        return new Response(JSON.stringify({ response: { classification: "good", needsImprovement: false, affirmation: "Clear.", conversationStarters: [] } }));
      }
      throw new TypeError("Failed to fetch");
    }));
    render(<AskCoachCarePanel conversationId="c1" draft="Thanks for waiting." onAcceptRevision={vi.fn()} onClose={vi.fn()} />);
    const field = (await screen.findByLabelText("Ask me anything about this draft", undefined, { timeout: 2000 })) as HTMLInputElement;
    fireEvent.input(field, { target: { value: "Is this too short?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const line = await screen.findByRole("alert");
    expect(line.textContent).toBe("The server did not answer, so no reply came back, and your question is back in the box.");
    expect((screen.getByLabelText("Ask me anything about this draft") as HTMLInputElement).value).toBe("Is this too short?");
  });
});
