// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * A reply that may already have reached the customer (cross-exam rounds 19 and 20, 2026-12-24; converted from the cross-examiner's tests).
 * Toasts are captured, so their wording is held.
 */
const toasts = vi.hoisted(() => ({ error: [] as string[], success: [] as string[] }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("@/components/care/ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: (m: string) => toasts.success.push(m), error: (m: string) => toasts.error.push(m), info: vi.fn() }) }));
vi.mock("@/components/care/ResolutionCaptureModal", () => ({ ResolutionCaptureModal: () => null }));

import { ConversationsApp } from "../ConversationsApp";

const convo = (id: string, subject: string) => ({
  id, companyId: "c1", status: "open", priority: "normal", subject, assignedAgentId: null, aiResponding: true,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z",
});
const message = (id: string, body: string) => ({ id, authorType: "customer", authorId: null, body, isInternalNote: false, createdAt: "2026-12-15T00:00:00Z" });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.sessionStorage.clear(); toasts.error.length = 0; toasts.success.length = 0; });

type Opts = { identity?: boolean; thread: () => unknown[]; post: () => Promise<Response> };
function stub(o: Opts) {
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) { posts.push(String(init.body)); return o.post(); }
    if (url.startsWith("/api/me/identity")) return o.identity === false ? new Response("{}", { status: 503 }) : ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha")] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: o.thread() });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
  return posts;
}
const noAnswer = () => Promise.reject(new TypeError("Failed to fetch"));
const sendWords = async (words: string) => {
  fireEvent.change(screen.getByLabelText(/Cmd\/Ctrl\+Enter to send\./), { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
  await settle(); await settle(); await settle();
};

describe("what the 'may already have been sent' question says is true", () => {
  it("the agent's identity did not load: a reply that DID land is not reported as 'read afterwards and did not show'", async () => {
    let landed = false;
    stub({
      identity: false,
      post: () => { landed = true; return noAnswer(); },
      thread: () => [
        message("m1", "Message from customer Alpha"),
        ...(landed ? [{ id: "new", authorType: "agent", authorId: "u1", body: "Your refund is on its way", isInternalNote: false, createdAt: "2026-12-15T01:00:00Z" }] : []),
      ],
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendWords("Your refund is on its way");
    // The reply IS in the thread now (it shows on screen), but with no current user id it can never be matched.
    expect(screen.getAllByText("Your refund is on its way").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    // The dialog must not tell the agent the thread was read and did not show the reply: it did show it.
    expect(screen.queryByText(/the conversation read afterwards did not show them/)).toBeNull();
  });

  it("sessionStorage refuses writes: the same words with no answer still ask before going to the customer again", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("QuotaExceededError"); });
    const posts = stub({ post: noAnswer, thread: () => [message("m1", "Message from customer Alpha")] });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendWords("Your refund is on its way");
    // The composer still holds the words (no answer is never cleared); the agent presses Send again.
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(screen.queryByText("This reply may already have been sent")).toBeTruthy();
    expect(posts.length).toBe(1);
  });

  it("an internal note with no answer: sending the same words as a customer reply is not told 'the customer may already have this reply'", async () => {
    const posts = stub({ post: noAnswer, thread: () => [message("m1", "Message from customer Alpha")] });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.keyDown(window, { key: "n" });
    await settle();
    await sendWords("Customer is waiting on the refund team");
    expect(posts[0]).toContain('"isInternalNote":true');
    fireEvent.keyDown(document.body, { key: "r" });
    await settle();
    expect(screen.getByLabelText("Reply to customer. Cmd/Ctrl+Enter to send.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    // A note never reaches the customer, so the customer cannot already have these words.
    expect(screen.queryByText(/customer may (still|already) have/)).toBeNull();
  });
});
