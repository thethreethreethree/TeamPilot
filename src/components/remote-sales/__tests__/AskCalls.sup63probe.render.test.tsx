// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AskCalls } from "../AskCalls";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); });
const calls = Array.from({ length: 3 }, (_, i) => ({ sessionId: `s${i}`, label: `Call ${i}` }));

describe("sup63: an on-demand agent whose answer is switched off", () => {
  it("does not hold the update or say 'not saved' about a canned line", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (u.includes("on-demand-agents") && init?.method === "POST") return new Response(JSON.stringify({ answer: null, suppressed: true }));
      if (u.includes("on-demand-agents")) return new Response(JSON.stringify({ agents: [{ id: "a1", name: "Risk check", instruction: "Find risks" }] }));
      return new Response(JSON.stringify({ chats: [] }));
    }));
    render(<AskCalls title="Ask" calls={calls} onDemand />);
    fireEvent.click(await screen.findByRole("button", { name: "Risk check" }));
    await screen.findByText(/isn't answering on this account/);
    const notSavedLine = !!screen.queryByText(/Risk check · not saved/);
    expect({ held: hasUnsentTyping(), notSavedLine }).toEqual({ held: false, notSavedLine: false });
  });
});
