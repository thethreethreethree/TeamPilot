// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AskCalls } from "../AskCalls";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

/**
 * Review round 59 follow-up: an on-demand agent's answer and a deep answer are saved nowhere, so while one is shown the
 * page waits for it before an automatic update or a sign-out redirect. A plain Ask is saved by the server and is not
 * marked (it names its chat; review round 61 marks one that names none or says saved: false).
 */
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const calls = Array.from({ length: 3 }, (_, i) => ({ sessionId: `s${i}`, label: `Call ${i}` }));
const many = Array.from({ length: 23 }, (_, i) => ({ sessionId: `m${i}`, label: `Call ${i}` }));

describe("AskCalls marks the answers it never saves (round 59)", () => {
  it("a plain Ask's answer is saved, so it is not marked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: "They want March.", chatId: "ch1", citations: [] }))));
    render(<AskCalls title="Ask" calls={calls} starters={["When?"]} />);
    fireEvent.click(screen.getByRole("button", { name: "When?" }));
    await screen.findByText(/They want March/);
    expect(hasUnsentTyping()).toBe(false);
  });
  it("a deep answer is marked; a plain Ask after it is not", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      const deep = !!JSON.parse(String(init!.body)).deep;
      return new Response(JSON.stringify({ answer: deep ? "Deep answer." : "Plain answer.", ...(deep ? {} : { chatId: "ch1" }), citations: [] }));
    }));
    render(<AskCalls title="Ask" calls={many} starters={["Who decides?"]} />);
    fireEvent.click(screen.getByLabelText(/Ask all 23 calls \(deep/));
    fireEvent.click(screen.getByRole("button", { name: "Who decides?" }));
    await screen.findByText(/Deep answer/);
    expect(hasUnsentTyping()).toBe(true);
    fireEvent.click(screen.getByLabelText(/Ask all 23 calls \(deep/));
    fireEvent.click(screen.getByRole("button", { name: "Who decides?" }));
    await screen.findByText(/Plain answer/);
    await waitFor(() => expect(hasUnsentTyping()).toBe(false));
  });
  it("an on-demand agent's answer is marked", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (!init?.method) return new Response(JSON.stringify({ agents: [{ id: "a1", name: "Risks raised", instruction: "List every risk." }] }));
      return new Response(JSON.stringify({ answer: "Price [1].", citations: [] }));
    }));
    render(<AskCalls title="Ask" calls={calls} onDemand />);
    expect(hasUnsentTyping()).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Risks raised" }));
    await screen.findByText(/Risks raised · not saved/);
    expect(hasUnsentTyping()).toBe(true);
  });
});
