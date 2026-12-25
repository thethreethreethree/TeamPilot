// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Supervisor round 29. The widget clients embed on their sites lets the visitor keep typing while a send is on its way;
 * a send that then failed put the first words back IN PLACE of the second message, which was lost. The unsent words now
 * come back above what was typed since. And a send whose words were kept but whose reply never came says so, as a
 * status, instead of leaving the visitor waiting in silence (both widgets).
 */
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({
  useVoiceMode: () => ({ voiceMode: false, voicePhase: "idle", voiceTranscript: "", startCall: () => {}, endCall: () => {}, retryCall: () => {}, permissionDeniedSteps: null }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareEmbeddedWidget } from "../CareEmbeddedWidget";
import { KEPT_NO_REPLY } from "@/lib/care/sendReadBack";

const TOKEN = "embed-1";
const FIRST = "First question";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** The send waits until released; then answers with `post`. The thread read after it: kept, absent or failing. */
function serve(post: "throw" | Response, after: "kept" | "absent" | "fail") {
  localStorage.setItem(`care-widget-session:${TOKEN}`, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let posted = false;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url.includes("/api/care/widget/bootstrap")) return json({ ok: true, widget: {} });
    if (url.endsWith("/messages") && init?.method === "POST") {
      posted = true;
      await gate;
      if (post === "throw") throw new TypeError("Failed to fetch");
      return post;
    }
    if (url.endsWith("/messages")) {
      if (posted && after === "fail") throw new TypeError("Failed to fetch");
      return json({ messages: posted && after === "kept" ? [{ id: "m1", authorType: "customer", body: FIRST, createdAt: "2026-12-24T00:00:00Z" }] : [] });
    }
    return json({});
  }));
  return () => release();
}
async function sendThenType(second: string) {
  render(<CareEmbeddedWidget embedToken={TOKEN} />);
  fireEvent.click(await screen.findByLabelText("Open support chat"));
  const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: FIRST } });
  fireEvent.click(screen.getByLabelText("Send"));
  await waitFor(() => expect(box.value).toBe(""));
  fireEvent.change(box, { target: { value: second } });
  return box;
}

describe("Embedded widget: what is typed during a send", () => {
  it("a refusal puts the first words back above the second message", async () => {
    const release = serve(json({ error: "This conversation is closed." }, 410), "absent");
    const box = await sendThenType("Second thought");
    await act(async () => release());
    expect(await screen.findByText("This conversation is closed.")).toBeTruthy();
    expect(box.value).toBe(`${FIRST}\n\nSecond thought`);
  });
  it("no answer and an unreadable thread keeps the second message too", async () => {
    const release = serve("throw", "fail");
    const box = await sendThenType("Second thought");
    await act(async () => release());
    await waitFor(() => expect(box.value).toBe(`${FIRST}\n\nSecond thought`));
  });
  it("words kept with no reply: a status line, the box keeps the second message", async () => {
    const release = serve(json({ saved: true }, 500), "kept");
    const box = await sendThenType("Second thought");
    await act(async () => release());
    expect((await screen.findByText(KEPT_NO_REPLY)).getAttribute("role")).toBe("status");
    expect(box.value).toBe("Second thought");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
