// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 37 survivors (chat-switched-kept, emb-switched-kept): words that may be in the conversation before
 * Start new make Send read "Send anyway". Pressing it is the deliberate choice, so it ends that state: if this send is
 * refused and the words come back, Send is the plain Send again. Nothing pinned the clear.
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

const WORDS = "Do you serve Austin?";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const msg = (id: string, body: string) => ({ id, authorType: "customer", body, createdAt: "2026-12-24T00:00:00Z" });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

type Widget = { name: string; key: string; mount: () => void; send: string };
const WIDGETS: Widget[] = [
  { name: "site chat widget", key: "elostate-care-session", mount: () => render(<CareChatWidget />), send: "Send message" },
  { name: "embedded widget", key: "care-widget-session:embed-9", mount: () => render(<CareEmbeddedWidget embedToken="embed-9" />), send: "Send" },
];

/** The first send (old conversation) is held until answered; the old thread cannot be read after it; the new
 *  conversation starts, and its send is refused with a sentence. */
function serve(w: Widget) {
  localStorage.setItem(w.key, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const st = { posted: 0, newPosts: [] as string[], answer: (_r: Response | Error) => {} };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return Promise.resolve(json({ ok: true, widget: {} }));
    if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
      st.posted += 1;
      return new Promise<Response>((res, rej) => { st.answer = (r) => (r instanceof Error ? rej(r) : res(r)); });
    }
    if (url === "/api/care/conversations/c1/messages") {
      if (st.posted) return Promise.resolve(json({ error: "x" }, 500));
      return Promise.resolve(json({ messages: [msg("old", "My old question")] }));
    }
    if (url === "/api/care/conversations" && init?.method === "POST") {
      return Promise.resolve(json({ conversationId: "c2", sessionToken: "t2" }));
    }
    if (url === "/api/care/conversations/c2/messages" && init?.method === "POST") {
      st.newPosts.push(String((JSON.parse(String(init.body)) as { body?: string }).body ?? ""));
      return Promise.resolve(json({ error: "That message is too long." }, 400));
    }
    if (url === "/api/care/conversations/c2/messages") return Promise.resolve(json({ messages: [] }));
    return Promise.resolve(json({}));
  }));
  return st;
}

describe.each(WIDGETS)("$name: Send anyway ends the switched state (cross-exam round 37)", (w) => {
  it("a Send anyway that is refused gives the words back under the plain Send", async () => {
    const st = serve(w);
    vi.spyOn(console, "error").mockImplementation(() => {});
    w.mount();
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = () => screen.getByLabelText("Type your message") as HTMLTextAreaElement;
    await screen.findByText("My old question");
    fireEvent.change(box(), { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText(w.send));
    await waitFor(() => expect(st.posted).toBe(1));
    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    fireEvent.click(await screen.findByRole("button", { name: "Start new" }));
    await waitFor(() => expect(screen.queryByText("My old question")).toBeNull());
    st.answer(new TypeError("Failed to fetch"));
    await waitFor(() => expect(box().value).toBe(WORDS));

    fireEvent.click(screen.getByRole("button", { name: "Send anyway" }));
    await waitFor(() => expect(st.newPosts).toEqual([WORDS]));
    await waitFor(() => expect(box().value).toBe(WORDS));
    expect(screen.getByRole("alert").textContent).toMatch(/That message is too long\./);
    expect(screen.queryByRole("button", { name: "Send anyway" })).toBeNull();
    expect((screen.getByLabelText(w.send) as HTMLButtonElement).disabled).toBe(false);
  });
});
