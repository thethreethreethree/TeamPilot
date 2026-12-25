// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 31: "Start a new conversation" pressed while a send was on its way. When that send was then refused
 * or got no answer and the words were not kept, both widgets dropped them: the box was empty and nothing said so. The
 * words now come back in the box for the new conversation, with a line saying what happened; the old thread stays off
 * screen. Words the read-back finds kept stay sent.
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

type Widget = { name: string; key: string; mount: () => void; send: string };
const WIDGETS: Widget[] = [
  { name: "site chat widget", key: "elostate-care-session", mount: () => render(<CareChatWidget />), send: "Send message" },
  { name: "embedded widget", key: "care-widget-session:embed-9", mount: () => render(<CareEmbeddedWidget embedToken="embed-9" />), send: "Send" },
];

/** The send is held; `after` is what reading the old thread returns once the send settles. */
function serve(w: Widget, after: unknown[]) {
  localStorage.setItem(w.key, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const st = { posted: 0, answer: (_r: Response | Error) => {} };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return Promise.resolve(json({ ok: true, widget: {} }));
    if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
      st.posted += 1;
      return new Promise<Response>((res, rej) => { st.answer = (r) => (r instanceof Error ? rej(r) : res(r)); });
    }
    if (url === "/api/care/conversations/c1/messages") {
      return Promise.resolve(json({ messages: st.posted ? after : [msg("old", "My old question")] }));
    }
    return Promise.resolve(json({}));
  }));
  return st;
}

async function sendThenStartNew(w: Widget, st: { posted: number }) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  w.mount();
  fireEvent.click(await screen.findByLabelText("Open support chat"));
  const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
  await screen.findByText("My old question");
  fireEvent.change(box, { target: { value: WORDS } });
  fireEvent.click(screen.getByLabelText(w.send));
  await waitFor(() => expect(st.posted).toBe(1));
  fireEvent.click(screen.getByLabelText("Start a new conversation"));
  fireEvent.click(await screen.findByRole("button", { name: "Start new" }));
  await waitFor(() => expect(screen.queryByText("My old question")).toBeNull());
  return box;
}

describe.each(WIDGETS)("$name: a send that settles after Start new", (w) => {
  it("a refusal with a sentence puts the words back for the new conversation and says so", async () => {
    const st = serve(w, []);
    const box = await sendThenStartNew(w, st);
    st.answer(json({ error: "Too many messages. Wait a moment." }, 429));
    await waitFor(() => expect(box.value).toBe(WORDS));
    expect(screen.getByText(/wasn't sent before you started a new conversation\. It is back in the box/)).toBeTruthy();
    expect(screen.queryByText("My old question")).toBeNull();
  });

  it("no answer and the old thread shows the words were not kept: they come back", async () => {
    const st = serve(w, [msg("old", "My old question")]);
    const box = await sendThenStartNew(w, st);
    st.answer(new TypeError("Failed to fetch"));
    await waitFor(() => expect(box.value).toBe(WORDS));
    expect(screen.getByText(/wasn't sent before you started a new conversation/)).toBeTruthy();
    expect(screen.queryByText("My old question")).toBeNull();
  });

  it("no answer and the old thread shows the words kept: they stay sent and the box stays empty", async () => {
    const st = serve(w, [msg("old", "My old question"), msg("new", WORDS)]);
    const box = await sendThenStartNew(w, st);
    st.answer(new TypeError("Failed to fetch"));
    await new Promise((r) => setTimeout(r, 80));
    expect(box.value).toBe("");
    expect(screen.queryByText(/before you started a new conversation/)).toBeNull();
  });
});
