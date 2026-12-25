// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Round 28, the widget clients embed on their own sites (A21: it behaves as the site chat widget does).
 *  · When the opening read of the thread failed, an earlier copy of the same words could not be told from this one, so a
 *    repeated message that was not saved read as kept and the box emptied. Now it says the message may have been sent.
 *  · A 2xx proves the words were saved: an answer with no thread in it reads the thread again and never puts them back.
 *  · A partial answer (only the new turns) is added to the thread instead of replacing it.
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
const WORDS = "yes";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const customer = (id: string, body = WORDS) => ({ id, authorType: "customer", body, createdAt: "2026-12-24T00:00:00Z" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** post: the send's answer. before / after: what reading the thread returns before and after the send ("fail" = fails). */
function serve(post: () => Promise<Response>, before: unknown[] | "fail", after: unknown[] | "fail") {
  localStorage.setItem(`care-widget-session:${TOKEN}`, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const seen = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
    if (url.endsWith("/messages") && init?.method === "POST") { seen.posts += 1; return post(); }
    if (url.endsWith("/messages")) {
      const list = seen.posts ? after : before;
      return list === "fail" ? json({ error: "Couldn't load messages." }, 500) : json({ messages: list });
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

describe("Embedded C.A.R.E widget: round 28", () => {
  it("thread never read, the same words said earlier with no time on them: says it may have been sent and keeps the words", async () => {
    serve(gateway, "fail", [{ id: "old", authorType: "customer", body: WORDS }]);
    const box = await send();
    const line = await screen.findByText(/^The server did not answer, so this message may have posted, and the conversation could not be read to check\. Send waits until Try again reads it, so it is not sent twice\./);
    expect(line.closest('[role="alert"]')).toBeTruthy();
    expect(box.value).toBe(WORDS);
  });

  // Sweep 2026-12-25: the copy's own time settles it when the thread before the press never loaded.
  it("thread never read, the same words said two days before the press: not sent, the words come back", async () => {
    serve(gateway, "fail", [customer("old")]);
    const box = await send();
    expect(await screen.findByText("Couldn't send. Please try again.")).toBeTruthy();
    expect(screen.queryByText(/may have posted/)).toBeNull();
    expect(box.value).toBe(WORDS);
  });

  it("thread never read and no copy of the words in it after the send: not sent, the words come back", async () => {
    serve(gateway, "fail", []);
    const box = await send();
    expect(await screen.findByText("Couldn't send. Please try again.")).toBeTruthy();
    expect(box.value).toBe(WORDS);
  });

  it("a 2xx with no thread in it and an unreadable thread keeps the words sent: the box stays empty, nothing failed", async () => {
    const seen = serve(() => json({ ok: true }), [], "fail");
    const box = await send();
    await waitFor(() => expect(seen.posts).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Couldn't send|may have been sent/)).toBeNull();
    expect(box.value).toBe("");
  });

  it("a partial answer adds the new turns and keeps the thread already on screen", async () => {
    const reply = { id: "a1", authorType: "ai", body: "Great, booked.", createdAt: "2026-12-24T00:00:01Z" };
    serve(() => json({ partial: true, messages: [customer("n1"), reply] }), [customer("h1", "Hello there")], "fail");
    await send();
    expect(await screen.findByText("Great, booked.")).toBeTruthy();
    expect(screen.getByText("Hello there")).toBeTruthy();
  });
});
