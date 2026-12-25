// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Sweep 2026-12-25: words held after no answer and an unreadable thread could only be sent by changing them, and the
 * visitor may want to send the same words. The held line now has Try again, which reads the thread: kept, the words
 * leave the box and anything typed after them stays; not there, Send is free for the same words; a read that fails again
 * says so and keeps Send off.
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

const A = "Do you serve Austin?";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const msg = (id: string, body: string, createdAt = "2026-12-24T00:00:00Z") => ({ id, authorType: "customer", body, createdAt });
const HELD = /^The server did not answer, so this message may have posted, and the conversation could not be read to check\. Send waits until Try again reads it, so it is not sent twice\./;
const START = /^The first part may have posted already, and the conversation could not be read to check\./;
const NOT_SENT = "The conversation read again does not show your message, so it was not sent. Press Send to send it.";
const KEPT = "Your message is in, but the reply didn't come through. Our team can see it in the conversation.";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

type Widget = { name: string; key: string; mount: () => void; send: string };
const WIDGETS: Widget[] = [
  { name: "site chat widget", key: "elostate-care-session", mount: () => render(<CareChatWidget />), send: "Send message" },
  { name: "embedded widget", key: "care-widget-session:embed-9", mount: () => render(<CareEmbeddedWidget embedToken="embed-9" />), send: "Send" },
];

/** POSTs answer in turn ("drop" = no answer); every thread read after the first answers as `st.thread` says. */
function serve(w: Widget, answers: Array<"drop" | "ok">, hold?: Promise<void>) {
  localStorage.setItem(w.key, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const st = { posts: [] as string[], thread: "fail" as "fail" | "absent" | "kept", reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
    if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
      const body = String((JSON.parse(String(init.body)) as { body?: string }).body ?? "");
      st.posts.push(body);
      if (hold) await hold;
      if ((answers[st.posts.length - 1] ?? "ok") === "drop") throw new TypeError("Failed to fetch");
      return json({ messages: [msg("old", "My old question"), msg(`m${st.posts.length}`, body)] });
    }
    if (url === "/api/care/conversations/c1/messages") {
      st.reads += 1;
      if (st.reads === 1) return json({ messages: [msg("old", "My old question")] });
      if (st.thread === "fail") return json({ error: "x" }, 500);
      return json({ messages: [msg("old", "My old question"), ...(st.thread === "kept" ? [msg("new", A, new Date().toISOString())] : [])] });
    }
    return json({});
  }));
  return st;
}
async function open(w: Widget) {
  vi.spyOn(console, "error").mockImplementation(() => {});
  w.mount();
  fireEvent.click(await screen.findByLabelText("Open support chat"));
  await screen.findByText("My old question");
  return () => screen.getByLabelText("Type your message") as HTMLTextAreaElement;
}
const sendBtn = (w: Widget) => screen.getByLabelText(w.send) as HTMLButtonElement;
const heldLine = (re: RegExp = HELD) => screen.getByText(re).closest("[role=alert]") as HTMLElement;

describe.each(WIDGETS)("$name: Try again on a held message (sweep 2026-12-25)", (w) => {
  it("a read that fails again says so and keeps Send off; one that does not show it frees Send for the same words", async () => {
    const st = serve(w, ["drop", "ok"]);
    const box = await open(w);
    fireEvent.change(box(), { target: { value: A } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(box().value).toBe(A));
    expect(heldLine().textContent).not.toMatch(/change it/);
    expect(sendBtn(w).disabled).toBe(true);
    fireEvent.click(within(heldLine()).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(heldLine().textContent).toMatch(/It still did not load\./));
    expect(sendBtn(w).disabled).toBe(true);
    st.thread = "absent";
    fireEvent.click(within(heldLine()).getByRole("button", { name: "Try again" }));
    expect((await screen.findByText(NOT_SENT)).closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByText(HELD)).toBeNull();
    expect(box().value).toBe(A);
    expect(sendBtn(w).disabled).toBe(false);
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(st.posts).toEqual([A, A]));
  });

  it("a read showing it was kept empties the box and says it is in", async () => {
    const st = serve(w, ["drop"]);
    const box = await open(w);
    fireEvent.change(box(), { target: { value: A } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(box().value).toBe(A));
    st.thread = "kept";
    fireEvent.click(within(heldLine()).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(KEPT)).toBeTruthy();
    expect(box().value).toBe("");
    expect(st.posts).toEqual([A]);
  });

  it("held words with more typed under them: kept, only the words typed after stay", async () => {
    let release: () => void = () => {};
    const st = serve(w, ["drop"], new Promise<void>((r) => { release = r; }));
    const box = await open(w);
    fireEvent.change(box(), { target: { value: A } });
    fireEvent.click(sendBtn(w));
    await waitFor(() => expect(st.posts).toEqual([A]));
    fireEvent.change(box(), { target: { value: "And on holidays?" } });
    release();
    await waitFor(() => expect(box().value).toBe(`${A}\n\nAnd on holidays?`));
    st.thread = "kept";
    fireEvent.click(within(heldLine(START)).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(box().value).toBe("And on holidays?"));
    expect(sendBtn(w).disabled).toBe(false);
  });
});

// Sweep 2026-12-25: when the thread before the press never loaded, a copy of the same words made long before the press is
// not this send, so the words are said not sent instead of held.
describe.each(WIDGETS)("$name: a copy older than the press", (w) => {
  it("thread before the press unread, the same words from two days ago: not sent, Send free", async () => {
    localStorage.setItem(w.key, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    const st = { reads: 0, posts: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
      if (url === "/api/care/conversations/c1/messages" && init?.method === "POST") {
        st.posts += 1;
        throw new TypeError("Failed to fetch");
      }
      if (url === "/api/care/conversations/c1/messages") {
        st.reads += 1;
        if (st.posts === 0) return json({ error: "x" }, 500);
        return json({ messages: [msg("old", A, "2026-01-01T00:00:00Z")] });
      }
      return json({});
    }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    w.mount();
    fireEvent.click(await screen.findByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: A } });
    fireEvent.click(sendBtn(w));
    expect((await screen.findByText("Couldn't send. Please try again.")).closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByText(HELD)).toBeNull();
    expect(box.value).toBe(A);
    expect(sendBtn(w).disabled).toBe(false);
  });
});
