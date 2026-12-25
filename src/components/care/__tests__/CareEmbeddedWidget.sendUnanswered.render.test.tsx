// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 27, carried to the widget clients embed on their own sites (A21: one feature, one behaviour). A send
 * whose answer was cut off, or that met a gateway page or no answer at all, put the customer's words back in the box,
 * though the route saves them before the reply runs: the customer sent them twice. The thread is now read back with the
 * send's session, and the words go back only when they were not kept.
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
const WORDS = "Do you open on Sundays?";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** post: the send's answer. after: what the thread reads as once sent ("fail" = the read fails). earlier: the same words said before. */
function serve(post: () => Promise<Response>, after: "kept" | "absent" | "fail", earlier = 0) {
  localStorage.setItem(`care-widget-session:${TOKEN}`, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const said = { authorType: "customer", body: WORDS, createdAt: "2026-12-23T00:00:00Z" };
  const seen = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
    if (url.endsWith("/messages") && init?.method === "POST") { seen.posts += 1; return post(); }
    if (url.endsWith("/messages")) {
      if (seen.posts && after === "fail") return Promise.reject(new TypeError("Failed to fetch"));
      const list = Array.from({ length: earlier }, (_, i) => ({ ...said, id: `old${i}` }));
      if (seen.posts && after === "kept") list.push({ ...said, id: "new", createdAt: "2026-12-24T00:00:00Z" });
      return json({ messages: list });
    }
    return json({});
  }));
  return seen;
}
async function send() {
  render(<CareEmbeddedWidget embedToken={TOKEN} />);
  fireEvent.click(await screen.findByLabelText("Open support chat"));
  const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: WORDS } });
  fireEvent.click(screen.getByLabelText("Send"));
  return box;
}
const gateway = () => Promise.resolve(new Response("<html>Gateway timeout</html>", { status: 504 }));

describe("Embedded C.A.R.E widget: a send with no clear answer", () => {
  it("a gateway page after the words were kept leaves them in the thread and the box empty", async () => {
    const seen = serve(gateway, "kept");
    const box = await send();
    await waitFor(() => expect(seen.posts).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Couldn't send|may have been sent/)).toBeNull();
    expect(box.value).toBe("");
    expect(screen.getAllByText(WORDS).length).toBeGreaterThan(0);
  });

  it("an answer cut off on the way back is a kept message, not a failure", async () => {
    serve(() => Promise.resolve(new Response('{"messages": [', { status: 200 })), "kept");
    const box = await send();
    await waitFor(() => expect(screen.getAllByText(WORDS).length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Couldn't|may have been sent/)).toBeNull();
    expect(box.value).toBe("");
  });

  it("the same words said earlier do not count as this one kept", async () => {
    serve(gateway, "absent", 1);
    const box = await send();
    expect(await screen.findByText("Couldn't send. Please try again.")).toBeTruthy();
    expect(box.value).toBe(WORDS);
  });

  it("no answer and an unreadable thread says it may have been sent, and keeps the words", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")), "fail");
    const box = await send();
    expect(await screen.findByText("The server did not answer, so this message may have posted, and the conversation could not be read to check. Send waits until Try again reads it, so it is not sent twice.")).toBeTruthy();
    expect(box.value).toBe(WORDS);
  });

  it("a refusal shows the route's own sentence and keeps the words", async () => {
    serve(() => json({ error: "This conversation is closed." }, 410), "absent");
    const box = await send();
    expect(await screen.findByText("This conversation is closed.")).toBeTruthy();
    expect(box.value).toBe(WORDS);
  });

  // Supervisor round 33, broken 6: a second message typed during the send came back under the held one, and Send
  // stayed off with no line saying to change the first part.
  it("held words with more typed under them show the line to change the first part", async () => {
    let fail: () => void = () => {};
    serve(() => new Promise<Response>((_r, rej) => { fail = () => rej(new TypeError("Failed to fetch")); }), "fail");
    const box = await send();
    fireEvent.change(box, { target: { value: "And on holidays?" } });
    fail();
    await waitFor(() => expect(box.value).toBe(`${WORDS}\n\nAnd on holidays?`));
    expect(screen.getByText(/The first part may have posted already, and the conversation could not be read to check\. Send waits until Try again reads it; what you typed after it stays\./)).toBeTruthy();
    expect((screen.getByLabelText("Send") as HTMLButtonElement).disabled).toBe(true);
  });
});
