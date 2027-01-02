// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AskCalls } from "../AskCalls";

/**
 * Review round 73. (1) The cross-exam's mutation left every test green when the saved document named every call asked
 * about instead of the calls the server read: an erased call left out of the answer must be left out of the save too.
 * (2) A deal whose named calls were all erased is answered from its record alone: no call was read, so the answer says
 * so and can't be kept as a document.
 */
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const calls = [{ sessionId: "s0", label: "Call 0" }, { sessionId: "s1", label: "Call 1" }];

function serve(answer: Record<string, unknown>) {
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u) === "/api/coach/remote/documents") {
      if (init?.method === "POST") {
        sent.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "d1" }));
      }
      return new Response(JSON.stringify({ available: true, documents: [] }));
    }
    return new Response(JSON.stringify(answer));
  }));
  return sent;
}

describe("AskCalls: erased calls (review round 73)", () => {
  it("saving the answer names only the calls the server read, and the answer says one was left out", async () => {
    const sent = serve({ answer: "They want March.", citations: [], chatId: "c1", saved: true, sessionIds: ["s1"] });
    render(<AskCalls title="Ask" calls={calls} starters={["When do they decide?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "When do they decide?" }));
    expect(await screen.findByText(/1 of the calls was erased at a customer's request and left out/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Save as document" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.sessionIds).toEqual(["s1"]);
  });
  it("every call erased, answered from the deal's record: it says so, and offers no Save as document", async () => {
    serve({ answer: "The deal is at Proposal.", chatId: null, citations: [], recordIncluded: true, recordOnly: true, saved: false });
    render(<AskCalls title="Ask" calls={calls} dealId="72000000-0000-4000-8000-000000000001" starters={["Where does this stand?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Where does this stand?" }));
    expect(await screen.findByText(/All 2 calls were erased at a customer's request, so this answer is from the deal's record alone/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save as document" })).toBeNull();
  });
});
