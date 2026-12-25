// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 28 — the send read-back in the two C.A.R.E widgets.
 *  1. The messages route saves the customer's words FIRST, then runs work that can throw. Its catch-all answered
 *     500 {"error":"Server error."}, a sentence, so the widgets called it a refusal and put the words back. The route now
 *     answers 500 {"saved":true} with no sentence once the words are saved (failAfterSave.test.ts); these cases pin that
 *     the widgets read that answer as unknown and settle it by reading the thread back.
 *  2. CareChatWidget's 401/404 recovery re-sends into a fresh conversation; a retry with no answer (or a gateway page)
 *     is treated as a refusal there too — the read-back is not used — so the words go back and a second send duplicates.
 *  3. copiesBefore is counted from the widget's on-screen list. When the thread failed to load (that list is empty) and
 *     the visitor said the same words earlier, a send that was NOT kept reads back as kept: the box empties and the
 *     visitor believes it was sent.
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
import { CareEmbeddedWidget } from "../CareEmbeddedWidget";
import { KEPT_NO_REPLY } from "@/lib/care/sendReadBack";

const KEY = "elostate-care-session";
const WORDS = "Do you serve Austin?";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const msg = (id: string) => ({ id, authorType: "customer", body: WORDS, createdAt: "2026-12-24T00:00:00Z" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

async function sendChat() {
  render(<CareChatWidget />);
  fireEvent.click(screen.getByLabelText("Open support chat"));
  const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: WORDS } });
  fireEvent.click(screen.getByLabelText("Send message"));
  return box;
}

describe("round 28: the widget read-back", () => {
  it("chat widget: the route's 500 {saved:true} after the words were saved is read back and does not put them back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/messages") && init?.method === "POST") { posted += 1; return json({ saved: true }, 500); }
      if (url.endsWith("/messages")) return json({ messages: posted ? [msg("new")] : [] });
      return json({});
    }));
    const box = await sendChat();
    await waitFor(() => expect(posted).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(box.value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
    // Round 29: the visitor is told the words are in and the reply did not come, never left in silence.
    expect((await screen.findByText(KEPT_NO_REPLY)).getAttribute("role")).toBe("status");
  });

  it("embedded widget: the route's 500 {saved:true} after the words were saved is read back and does not put them back", async () => {
    const TOKEN = "embed-1";
    localStorage.setItem(`care-widget-session:${TOKEN}`, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
      if (url.endsWith("/messages") && init?.method === "POST") { posted += 1; return json({ saved: true }, 500); }
      if (url.endsWith("/messages")) return json({ messages: posted ? [msg("new")] : [] });
      return json({});
    }));
    render(<CareEmbeddedWidget embedToken={TOKEN} />);
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(posted).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(box.value).toBe("");
  });

  it("chat widget: a recovery re-send with no answer, kept in the fresh conversation, does not put the words back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let retried = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/care/conversations" && init?.method === "POST") return json({ conversationId: "c2", sessionToken: "t2" });
      if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") return json({ error: "Conversation not found." }, 404);
      if (url === "/api/care/conversations/c2/messages" && init?.method === "POST") { retried += 1; return Promise.reject(new TypeError("Failed to fetch")); }
      if (url === "/api/care/conversations/c2/messages") return json({ messages: retried ? [msg("new")] : [] });
      if (url === "/api/care/conversations/c1/messages") return json({ messages: [] });
      return json({});
    }));
    const box = await sendChat();
    await waitFor(() => expect(retried).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(box.value).toBe("");
  });

  it("chat widget: thread failed to load, same words said earlier, send NOT kept — the words come back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/messages") && init?.method === "POST") { posted += 1; return Promise.resolve(new Response("<html>", { status: 504 })); }
      // The opening read fails; the read-back after the send works and shows only the EARLIER copy.
      if (url.endsWith("/messages")) return posted ? json({ messages: [msg("old")] }) : json({ error: "Couldn't load messages." }, 500);
      return json({});
    }));
    const box = await sendChat();
    await waitFor(() => expect(posted).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(box.value).toBe(WORDS);
  });
});
