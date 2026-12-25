// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 30: the widget clients embed kept a stored session the server no longer accepts (401 token,
 * 404 conversation), so every retry sent the same dead session and failed the same way. Now the session is dropped
 * and the words come back, so one more press of Send starts a fresh conversation with them.
 */
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({
  useVoiceMode: () => ({ voiceMode: false, voicePhase: "idle", voiceTranscript: "", startCall: () => {}, endCall: () => {}, retryCall: () => {}, permissionDeniedSteps: null }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareEmbeddedWidget } from "../CareEmbeddedWidget";

const TOKEN = "embed-1";
const KEY = `care-widget-session:${TOKEN}`;
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function serve(deadStatus: number, deadError: string) {
  localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; headers?: Record<string, string> }) => {
    if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
    if (url === "/api/care/conversations" && init?.method === "POST") { posts.push("start"); return json({ conversationId: "c2", sessionToken: "t2" }); }
    if (url.endsWith("/messages") && init?.method === "POST") {
      posts.push(url);
      if (url.includes("/c1/")) return json({ error: deadError }, deadStatus);
      return json({ messages: [{ id: "n1", authorType: "customer", body: "hello", createdAt: "2026-12-25T00:00:00Z" }] });
    }
    if (url.endsWith("/messages")) return json({ messages: [] });
    return json({});
  }));
  return posts;
}

async function typeAndSend() {
  render(<CareEmbeddedWidget embedToken={TOKEN} />);
  fireEvent.click(await screen.findByLabelText("Open support chat"));
  const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "hello" } });
  fireEvent.click(screen.getByLabelText("Send"));
  return box;
}

describe("Embedded C.A.R.E widget: a session the server no longer accepts", () => {
  for (const [status, said] of [[401, "Invalid session."], [404, "Conversation not found."]] as const) {
    it(`a ${status} drops the stored session, keeps the words, and the next Send starts a fresh conversation`, async () => {
      const posts = serve(status, said);
      const box = await typeAndSend();
      expect(await screen.findByText("This conversation has ended. Press Send to start a new one with your message.")).toBeTruthy();
      expect(box.value).toBe("hello");
      // The unsent words are not left in the thread as a bubble that reads as sent.
      expect(screen.queryByText("hello", { ignore: "textarea, script, style" })).toBeNull();
      expect(localStorage.getItem(KEY)).toBeNull();
      fireEvent.click(screen.getByLabelText("Send"));
      await waitFor(() => expect(posts).toEqual([
        "/api/care/conversations/c1/messages",
        "start",
        "/api/care/conversations/c2/messages",
      ]));
      await waitFor(() => expect(box.value).toBe(""));
      expect(JSON.parse(localStorage.getItem(KEY) ?? "{}").conversationId).toBe("c2");
    });
  }

  it("what the visitor typed and has not sent stays in the box through Start new", async () => {
    serve(401, "Invalid session.");
    render(<CareEmbeddedWidget embedToken={TOKEN} />);
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "A new question" } });
    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    fireEvent.click(await screen.findByRole("button", { name: "Start new" }));
    await waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());
    expect(box.value).toBe("A new question");
  });

  it("a 410 closed conversation is not treated as a dead session: the route's words show and the session stays", async () => {
    serve(410, "This conversation is closed.");
    const box = await typeAndSend();
    expect(await screen.findByText("This conversation is closed.")).toBeTruthy();
    expect(box.value).toBe("hello");
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });
});
