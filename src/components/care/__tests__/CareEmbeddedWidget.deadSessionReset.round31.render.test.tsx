// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 31: a send refused because the session had died (401/404) dropped the session but left the dead
 * conversation's "a member of our team will reply" note on screen. It now clears as Start new clears it, and words
 * typed while the send was out stay with the ones that come back.
 */
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({
  useVoiceMode: () => ({ voiceMode: false, voicePhase: "idle", voiceTranscript: "", startCall: () => {}, endCall: () => {}, retryCall: () => {}, permissionDeniedSteps: null }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareEmbeddedWidget } from "../CareEmbeddedWidget";

const TOKEN = "embed-2";
const KEY = `care-widget-session:${TOKEN}`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const WAITING = /A member of our team will reply right here/;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function serve() {
  localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const st = { answer: (_r: Response) => {} };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return Promise.resolve(json({ ok: true, widget: {} }));
    if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
      return new Promise<Response>((res) => { st.answer = res; });
    }
    if (url === "/api/care/conversations/c1/messages") {
      return Promise.resolve(json({ messages: [], conversation: { aiResponding: false } }));
    }
    return Promise.resolve(json({}));
  }));
  return st;
}

describe("Embedded widget: a dead session on send", () => {
  it("clears the dead conversation's waiting note and keeps words typed meanwhile", async () => {
    const st = serve();
    render(<CareEmbeddedWidget embedToken={TOKEN} />);
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    expect(await screen.findByText(WAITING)).toBeTruthy();
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(box.value).toBe(""));
    fireEvent.change(box, { target: { value: "and one more thing" } });
    st.answer(json({ error: "Invalid session." }, 401));
    expect(await screen.findByText("This conversation has ended. Press Send to start a new one with your message.")).toBeTruthy();
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(box.value).toContain("hello");
    expect(box.value).toContain("and one more thing");
  });
});
