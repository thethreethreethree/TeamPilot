// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * A reply that may already have reached the customer (cross-exam round 19, 2026-12-24; from the cross-examiner's tests).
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
const PH = "Type your reply… (Cmd/Ctrl+Enter to send)";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); toasts.error.length = 0; toasts.success.length = 0; });

function stub(post: () => Promise<Response>, opts: { brokenRereadOfA?: () => boolean; taken?: boolean; copilot?: () => Promise<Response>; threadOfA?: () => unknown[] | null; holdRereadOfA?: () => Promise<void> | null } = {}) {
  const reads: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) return post();
    if (url.endsWith("/co-pilot")) return opts.copilot ? opts.copilot() : ok({ draft: "Co-pilot draft for Bravo", reasoning: "because" });
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
    if (url === "/api/care/agent/conversations/a") {
      reads.push("a");
      const hold = opts.holdRereadOfA?.();
      if (hold) await hold;
      // 200 whose body is cut off (connection dropped mid-body): json() rejects.
      if (opts.brokenRereadOfA?.()) return new Response("{\"messages\": [", { status: 200 });
      return ok({ messages: opts.threadOfA?.() ?? [message("m1", "Message from customer Alpha")] });
    }
    if (url === "/api/care/agent/conversations/b") return ok({ messages: [message("m2", "Message from customer Bravo")] });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
  return reads;
}

describe("an unconfirmed reply", () => {
  it("still asks before the same words go to the same customer again after a reply was sent in another conversation", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (init?.method === "POST" && url.endsWith("/messages")) {
        posts.push(url);
        if (url.includes("/conversations/a/")) throw new TypeError("Failed to fetch");
        return ok({ ok: true });
      }
      if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
      if (url === "/api/care/agent/conversations/a") return ok({ messages: [message("m1", "Message from customer Alpha")] });
      if (url === "/api/care/agent/conversations/b") return ok({ messages: [message("m2", "Message from customer Bravo")] });
      if (url.endsWith("/events")) return ok({ events: [] });
      return ok({});
    }));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(posts.filter((p) => p.includes("/a/")).length).toBe(1);

    // The agent answers another customer, successfully.
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Thanks Bravo" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();

    // Back on Alpha, the same words again: the customer may already have them.
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.queryByText("This reply may already have been sent")).toBeTruthy();
    expect(posts.filter((p) => p.includes("/a/")).length).toBe(1);
  });

  const sendOnA = async (words: string) => {
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: words } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle(); await settle();
  };
  const noAnswer = () => Promise.reject(new TypeError("Failed to fetch"));

  it("says the thread was read and did not show the reply only when it was read", async () => {
    stub(noAnswer);
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendOnA("Your refund is on its way");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText(/the conversation read afterwards did not show them/)).toBeTruthy();
  });

  it("says the conversation could not be checked when the read after the send failed", async () => {
    let failReads = false;
    stub(noAnswer, { brokenRereadOfA: () => failReads });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    failReads = true;
    await sendOnA("Your refund is on its way");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText(/the conversation could not be checked afterwards/)).toBeTruthy();
    expect(screen.queryByText(/read afterwards did not show them/)).toBeNull();
  });

  it("still asks after the screen is closed and opened again", async () => {
    stub(noAnswer);
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendOnA("Your refund is on its way");
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText("This reply may already have been sent")).toBeTruthy();
  });

  it("other words to the same customer go without the question, and do not clear it for the first words", async () => {
    let posts = 0;
    stub(() => (++posts === 1 ? noAnswer() : Promise.resolve(ok({ ok: true }))));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendOnA("Your refund is on its way");
    await sendOnA("One more thing");
    expect(screen.queryByText("This reply may already have been sent")).toBeNull();
    expect(posts).toBe(2);
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText("This reply may already have been sent")).toBeTruthy();
  });

  it("two different replies with no answer in one conversation each still ask", async () => {
    stub(noAnswer);
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendOnA("Your refund is on its way");
    await sendOnA("One more thing");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText("This reply may already have been sent")).toBeTruthy();
  });

  // Cross-exam round 20: each of these survived a mutation of the code they describe.
  const sendAgainOnA = async (words: string) => {
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: words } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
  };

  it("a reply the re-read shows as landed is forgotten: the same words later go without a question", async () => {
    let landed = false;
    let posts = 0;
    stub(() => { posts++; landed = true; return noAnswer(); }, {
      threadOfA: () => [
        message("m1", "Message from customer Alpha"),
        ...(landed ? [{ id: "new", authorType: "agent", authorId: "u1", body: "Your refund is on its way", isInternalNote: false, createdAt: "2026-12-15T01:00:00Z" }] : []),
      ],
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendOnA("Your refund is on its way");
    await sendAgainOnA("Your refund is on its way");
    expect(screen.queryByText("This reply may already have been sent")).toBeNull();
    expect(posts).toBe(2);
  });

  it("after the agent chose Send again and it went, the same words later go without a question", async () => {
    let posts = 0;
    stub(() => (++posts === 1 ? noAnswer() : Promise.resolve(ok({ ok: true }))));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendOnA("Your refund is on its way");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(await screen.findByRole("button", { name: "Send again" }));
    await settle(); await settle();
    expect(posts).toBe(2);
    await sendAgainOnA("Your refund is on its way");
    expect(screen.queryByText("This reply may already have been sent")).toBeNull();
    expect(posts).toBe(3);
  });

  it("no answer that arrives after the agent moved to another conversation still asks on the way back", async () => {
    let fail: (e: unknown) => void = () => {};
    let posts = 0;
    stub(() => { posts++; return new Promise<Response>((_r, rej) => { fail = rej; }); });
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => { fail(new TypeError("Failed to fetch")); });
    await settle(); await settle();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    await sendAgainOnA("Your refund is on its way");
    expect(screen.getByText("This reply may already have been sent")).toBeTruthy();
    expect(posts).toBe(1);
  });

  it("a note sent again is asked about as a note, never as something the customer may have", async () => {
    let posts = 0;
    stub(() => { posts++; return noAnswer(); });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.keyDown(window, { key: "n" });
    await settle();
    fireEvent.change(screen.getByLabelText(/Cmd\/Ctrl\+Enter to send\./), { target: { value: "Customer is waiting on the refund team" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle(); await settle();
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText("This note may already have been saved")).toBeTruthy();
    expect(screen.queryByText(/customer may (still|already) have/)).toBeNull();
    expect(posts).toBe(1);
  });
});
