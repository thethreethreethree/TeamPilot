// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 28: a send on a stale session (401/404) starts a fresh conversation and sends the words again. That
 * retry put the words back in the box whenever it got no answer or a gateway page, though the server may have saved
 * them, so the visitor sent them a second time. The retry now follows the first send's rule: an unknown answer reads
 * the fresh thread, and the words go back only when the thread shows they were not kept.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({ useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {} }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";

const KEY = "elostate-care-session";
const WORDS = "Do you serve Austin?";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  readHeaders.length = 0;
});

/**
 * The stored session is stale (the first send answers 404); the fresh conversation is c2. `retry` is what the send on
 * c2 answers; `freshThread` is what reading c2 returns afterwards ("fail" for an unreadable thread).
 */
function serve(retry: () => Promise<Response>, freshThread: "kept" | "empty" | "fail") {
  localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; headers?: Record<string, string> }) => {
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url}`);
    if (method === "GET" && url === "/api/care/conversations/c2/messages") readHeaders.push(init?.headers?.["x-care-session"]);
    if (url === "/api/care/conversations" && method === "POST") return json({ conversationId: "c2", sessionToken: "t2" });
    if (url === "/api/care/conversations/c1/messages" && method === "POST") return json({ error: "Conversation not found." }, 404);
    if (url === "/api/care/conversations/c2/messages" && method === "POST") return retry();
    if (url === "/api/care/conversations/c2/messages") {
      if (freshThread === "fail") return Promise.reject(new TypeError("Failed to fetch"));
      return json({ messages: freshThread === "kept" ? [{ id: "n1", authorType: "customer", body: WORDS, createdAt: "2026-12-25T00:00:00Z" }] : [] });
    }
    return json({ messages: [] });
  }));
  return calls;
}

async function send() {
  render(<CareChatWidget />);
  fireEvent.click(screen.getByLabelText("Open support chat"));
  const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: WORDS } });
  fireEvent.click(screen.getByLabelText("Send message"));
  return box;
}

// The session token each read of the fresh thread carried.
const readHeaders: Array<string | undefined> = [];
const reads = (calls: string[]) => calls.filter((c) => c === "GET /api/care/conversations/c2/messages").length;

describe("Care chat widget: the retry after a stale session", () => {
  it("a gateway page on the retry, with the words kept in the fresh thread, leaves them there and the box empty", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const calls = serve(() => Promise.resolve(new Response("<html>Gateway timeout</html>", { status: 504 })), "kept");
    const box = await send();
    await waitFor(() => expect(reads(calls)).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box.value).toBe("");
    expect(screen.getAllByText(WORDS).length).toBeGreaterThan(0);
    // The read-back of the fresh thread carries the fresh session's token, not the stale one (cross-exam round 29).
    expect(readHeaders.length).toBeGreaterThan(0);
    expect(readHeaders.every((h) => h === "t2")).toBe(true);
    // Sent once on the fresh conversation, never a second time.
    expect(calls.filter((c) => c === "POST /api/care/conversations/c2/messages").length).toBe(1);
  });

  it("no answer to the retry and an unreadable thread says the message may have been sent, and keeps the words", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serve(() => Promise.reject(new TypeError("Failed to fetch")), "fail");
    const box = await send();
    expect(await screen.findByText("The server did not answer, so this message may have posted, and the conversation could not be read to check. Send waits until Try again reads it, so it is not sent twice.")).toBeTruthy();
    expect(box.value).toBe(WORDS);
    // Supervisor round 32: the visitor cannot see the old thread, so Send waits until the words change.
    expect((screen.getByRole("button", { name: "Send message" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: WORDS + " (again)" } });
    expect((screen.getByRole("button", { name: "Send message" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("no answer to the retry, read back as not kept, puts the words back to send again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serve(() => Promise.reject(new TypeError("Failed to fetch")), "empty");
    const box = await send();
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't send. Please try again.");
    expect(box.value).toBe(WORDS);
  });

  it("a retry refused in the route's words is a refusal: the words go back, even with a copy in the thread", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The thread holds the words, so a read-back would have cleared the box: the box keeping them shows none was used.
    serve(() => json({ error: "This conversation is closed." }, 410), "kept");
    const box = await send();
    // The banner names what happened to the retry, not the old conversation the first answer was about (round 29).
    expect((await screen.findByRole("alert")).textContent).toBe("This conversation is closed.");
    expect(box.value).toBe(WORDS);
  });

  it("a retry refused with no sentence shows the plain line, not the old conversation's 'not found'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serve(() => Promise.resolve(new Response("", { status: 400 })), "empty");
    const box = await send();
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't send. Please try again.");
    expect(box.value).toBe(WORDS);
  });
});
