// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 30, D5. The site chat widget's 2xx-but-cut-off branch runs BEFORE its stale() check:
 *   const data = await res.json().catch(() => null);
 *   if (!data || typeof data !== "object") { void loadMessages(); return; }   // no stale() guard
 *   if (stale()) return;
 * loadMessages is the closure from the render the send started on, so it still holds the OLD session. When the visitor
 * starts a new conversation while the answer body is still arriving and the body is then cut off, the old thread is
 * read and put back on screen under the new, empty conversation (the exact round-29 leak, through the one branch the
 * round-29 guard missed). The embedded widget checks stale() before its loadMessages (A21: the two now differ).
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({
  useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {}, voiceMode: false, voicePhase: "idle", voiceTranscript: "", startCall: () => {}, endCall: () => {}, permissionDeniedSteps: null }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";

const KEY = "elostate-care-session";
const WORDS = "Do you serve Austin?";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const msg = (id: string, body = WORDS) => ({ id, authorType: "customer", body, createdAt: "2026-12-24T00:00:00Z" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("D5: a 200 whose body is cut off after the visitor started a new conversation", () => {
  it("does not put the old thread back on screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let cut: (e: Error) => void = () => {};
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
        posted += 1;
        // Headers arrive (200), the body never finishes: it is cut off later.
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode('{"messages":['));
            cut = (e) => c.error(e);
          },
        });
        return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "application/json" } }));
      }
      if (url === "/api/care/conversations/c1/messages") return json({ messages: [msg("old", "My old private question")] });
      return json({});
    }));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    await screen.findByText("My old private question");
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText("Send message"));
    await waitFor(() => expect(posted).toBe(1));
    await new Promise((r) => setTimeout(r, 20));
    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    fireEvent.click(await screen.findByRole("button", { name: "Start new" }));
    await waitFor(() => expect(screen.queryByText("My old private question")).toBeNull());
    cut(new TypeError("network error"));
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.queryByText("My old private question")).toBeNull();
  });
});
