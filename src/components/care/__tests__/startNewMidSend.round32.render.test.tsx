// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 32 survivors (CW3/EW3, CW4/EW4, CW9/EW7, CW7/CW11, EW13): a send that settles after "Start a new
 * conversation", in each shape no test pinned. Words not known to be kept come back (and Send waits until they change,
 * since the old thread cannot be checked); words the route or the old thread says were kept never come back; words typed
 * in the new conversation are kept below; the old thread never returns to the screen.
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

/** The send is held; `after` is what reading the old thread returns once the send settles ("fail" = it cannot be read). */
function serve(w: Widget, after: unknown[] | "fail") {
  localStorage.setItem(w.key, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const st = { posted: 0, answer: (_r: Response | Error) => {} };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return Promise.resolve(json({ ok: true, widget: {} }));
    if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
      st.posted += 1;
      return new Promise<Response>((res, rej) => { st.answer = (r) => (r instanceof Error ? rej(r) : res(r)); });
    }
    if (url === "/api/care/conversations/c1/messages") {
      if (st.posted && after === "fail") return Promise.resolve(json({ error: "x" }, 500));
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
  return () => screen.getByLabelText("Type your message") as HTMLTextAreaElement;
}

describe.each(WIDGETS)("$name: after Start new (round 32)", (w) => {
  it("no answer and the old thread cannot be read: the words come back, said honestly, and can be sent in the new one", async () => {
    // Supervisor round 34: the line invited sending them while Send stayed off. The new conversation does not hold them,
    // so Send is free. Cross-exam round 35: the visitor cannot see the old conversation, so the line never asks them to
    // check it, and Send reads "Send anyway" while those words are in the box, back to plain Send once they change.
    const st = serve(w, "fail");
    const box = await sendThenStartNew(w, st);
    st.answer(new TypeError("Failed to fetch"));
    await waitFor(() => expect(box().value).toBe(WORDS));
    const line = screen.getByRole("alert").textContent ?? "";
    expect(line).toMatch(/in the conversation before this one\. It is back in the box: press Send anyway to send it in this conversation too\.$/);
    expect(line).not.toMatch(/if it did not arrive|check/i);
    expect(screen.queryByLabelText(w.send)).toBeNull();
    const anyway = screen.getByRole("button", { name: "Send anyway" }) as HTMLButtonElement;
    expect(anyway.disabled).toBe(false);
    expect(anyway.textContent).toBe("Send anyway");
    fireEvent.change(box(), { target: { value: "Do you serve Austin, Texas?" } });
    expect(screen.queryByRole("button", { name: "Send anyway" })).toBeNull();
    expect((screen.getByLabelText(w.send) as HTMLButtonElement).disabled).toBe(false);
    // Supervisor round 37: the line naming Send anyway went on saying so over the plain Send.
    expect(screen.queryByText(/press Send anyway/)).toBeNull();
    fireEvent.change(box(), { target: { value: WORDS } });
    expect(screen.getByRole("button", { name: "Send anyway" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/press Send anyway/);
  });

  it("no answer, old thread unreadable, words typed since: Send still reads Send anyway while the old words lead", async () => {
    const st = serve(w, "fail");
    const box = await sendThenStartNew(w, st);
    fireEvent.change(box(), { target: { value: "Also, what are your hours?" } });
    st.answer(new TypeError("Failed to fetch"));
    await waitFor(() => expect(box().value).toBe(`${WORDS}\n\nAlso, what are your hours?`));
    expect(screen.getByRole("button", { name: "Send anyway" })).toBeTruthy();
  });

  it("no answer and the old thread shows the words were not kept: plain Send, since they were not sent", async () => {
    const st = serve(w, [msg("old", "My old question")]);
    const box = await sendThenStartNew(w, st);
    st.answer(new TypeError("Failed to fetch"));
    await waitFor(() => expect(box().value).toBe(WORDS));
    expect(screen.getByRole("alert").textContent).toMatch(/wasn't sent before you started a new conversation/);
    expect(screen.queryByRole("button", { name: "Send anyway" })).toBeNull();
    expect((screen.getByLabelText(w.send) as HTMLButtonElement).disabled).toBe(false);
  });

  it("words held in the old thread are freed by Start new, so Send is never off with nothing saying why", async () => {
    // Supervisor round 34: after a no-answer hold, Start new cleared the line but not the hold.
    const st = serve(w, "fail");
    vi.spyOn(console, "error").mockImplementation(() => {});
    w.mount();
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    await screen.findByText("My old question");
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(screen.getByLabelText(w.send));
    await waitFor(() => expect(st.posted).toBe(1));
    st.answer(new TypeError("Failed to fetch"));
    await waitFor(() => expect(box.value).toBe(WORDS));
    expect((screen.getByLabelText(w.send) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    fireEvent.click(await screen.findByRole("button", { name: "Start new" }));
    await waitFor(() => expect(screen.queryByText("My old question")).toBeNull());
    expect((screen.getByLabelText("Type your message") as HTMLTextAreaElement).value).toBe(WORDS);
    expect((screen.getByLabelText(w.send) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a 500 that says the words were saved, with the old thread unreadable: they never come back", async () => {
    const st = serve(w, "fail");
    const box = await sendThenStartNew(w, st);
    st.answer(json({ saved: true }, 500));
    await new Promise((r) => setTimeout(r, 80));
    expect(box().value).toBe("");
    expect(screen.queryByText(/before you started a new conversation/)).toBeNull();
  });

  it("a gateway page with no sentence while the old thread shows the words kept: no restore", async () => {
    const st = serve(w, [msg("old", "My old question"), msg("new", WORDS)]);
    const box = await sendThenStartNew(w, st);
    st.answer(new Response("<html>504 Gateway Timeout</html>", { status: 504, headers: { "content-type": "text/html" } }));
    await new Promise((r) => setTimeout(r, 80));
    expect(box().value).toBe("");
    expect(screen.queryByText(/before you started a new conversation/)).toBeNull();
  });

  it("words typed in the new conversation stay, with the unsent words above them", async () => {
    const st = serve(w, [msg("old", "My old question")]);
    const box = await sendThenStartNew(w, st);
    fireEvent.change(box(), { target: { value: "Also, what are your hours?" } });
    st.answer(new TypeError("Failed to fetch"));
    await waitFor(() => expect(box().value).toBe(`${WORDS}\n\nAlso, what are your hours?`));
  });

  it("a 200 with the old thread after Start new keeps that thread off screen", async () => {
    const st = serve(w, [msg("old", "My old question")]);
    await sendThenStartNew(w, st);
    st.answer(json({ messages: [msg("old", "My old question"), msg("new", WORDS), { id: "r1", authorType: "ai", body: "Yes, we serve Austin.", createdAt: "2026-12-24T00:01:00Z" }], reply: { id: "r1", authorType: "ai", body: "Yes, we serve Austin.", createdAt: "2026-12-24T00:01:00Z" } }));
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.queryByText("My old question")).toBeNull();
    expect(screen.queryByText("Yes, we serve Austin.")).toBeNull();
  });
});
