// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 28 — guards that no test held (each was removed by a mutation and every existing test still passed):
 *  · CareChatWidget's 401/404 recovery: a re-send that saved but whose answer was cut off must not read as a failure.
 *  · sendReadBack counts only the CUSTOMER's copies: the same words from the assistant are not this message kept.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({ useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {} }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";

const KEY = "elostate-care-session";
const WORDS = "Do you serve Austin?";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

async function send() {
  render(<CareChatWidget />);
  fireEvent.click(screen.getByLabelText("Open support chat"));
  const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: WORDS } });
  fireEvent.click(screen.getByLabelText("Send message"));
  return box;
}

describe("cross-exam 28: send guards with no test", () => {
  it("a recovery re-send that saved but was cut off keeps the box empty and says nothing failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let retried = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/care/conversations" && init?.method === "POST") return json({ conversationId: "c2", sessionToken: "t2" });
      if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") return json({ error: "Conversation not found." }, 404);
      if (url === "/api/care/conversations/c2/messages" && init?.method === "POST") { retried += 1; return Promise.resolve(new Response("{\"messages\": [", { status: 200 })); }
      if (url === "/api/care/conversations/c2/messages") return json({ messages: retried ? [{ id: "m1", authorType: "customer", body: WORDS, createdAt: "2026-12-24T00:00:00Z" }] : [] });
      return json({ messages: [] });
    }));
    const box = await send();
    await waitFor(() => expect(retried).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box.value).toBe("");
  });

  it("the assistant saying the same words is not the customer's message kept", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/messages") && init?.method === "POST") { posted += 1; return Promise.resolve(new Response("<html>", { status: 504 })); }
      if (url.endsWith("/messages")) return json({ messages: posted ? [{ id: "a1", authorType: "ai", body: WORDS, createdAt: "2026-12-24T00:00:00Z" }] : [] });
      return json({});
    }));
    const box = await send();
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't send. Please try again.");
    expect(box.value).toBe(WORDS);
  });
});
