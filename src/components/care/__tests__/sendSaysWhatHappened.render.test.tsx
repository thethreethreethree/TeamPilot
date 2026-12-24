// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * What a send says matches what happened (cross-exam round 13, 2026-12-24; adapted from the cross-examiner's tests).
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

// The kept replies, one per conversation (cross-exam round 17). keptLatest is the most recently kept one.
const KEPT = "care:reply-drafts.v2";
const keptRaw = () => window.sessionStorage.getItem(KEPT) ?? "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const keptAll = (): Record<string, any> => JSON.parse(window.sessionStorage.getItem(KEPT) ?? "{}");
const keptLatest = () => {
  const all = keptAll();
  const ids = Object.keys(all);
  const id = ids[ids.length - 1];
  return id ? { conversationId: id, ...all[id] } : {};
};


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

describe("a send says what happened", () => {
  it("F1: a reply that landed is never reported as not sent when the thread re-read fails; it says it was sent", async () => {
    let posted = false;
    stub(async () => { posted = true; return ok({ ok: true }); }, { brokenRereadOfA: () => posted });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(toasts.error.filter((m) => m.startsWith("Couldn't send"))).toEqual([]);
    expect(toasts.error).toContain("Sent. Couldn't refresh the conversation, so your reply may not show yet.");
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("");
    expect(keptRaw()).not.toContain("Your refund is on its way");
  });

  // Round 17: one kept reply per conversation. Before, a reply typed in Bravo took the only slot, so Alpha's refused reply
  // could not be kept; now both are, each for its own conversation.
  it("F2: a refusal after the agent kept another conversation's reply keeps both, each for its own conversation", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("Co-pilot draft for Bravo");
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    const said = toasts.error.join(" | ");
    expect(said).toContain("Couldn't send your reply in “Order for Alpha” — Closed");
    expect(said).toContain("Couldn't send your reply in “Order for Alpha” — Closed. Your reply is kept in that conversation's reply box.");
    expect(said).not.toMatch(/could not be kept|no longer kept/);
    expect(keptAll().b?.text).toBe("Co-pilot draft for Bravo");
    expect(keptAll().a?.text).toBe("Reply for Alpha");
  });

  it("R17: a route sentence that ends in a full stop is not given a second one", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await settle();
    await act(async () => answer(new Response(JSON.stringify({ error: "This conversation is closed." }), { status: 409 })));
    await settle();
    expect(toasts.error).toContain("Couldn't send your reply in “Order for Alpha” — This conversation is closed. Your reply is kept in that conversation's reply box.");
  });

  it("a refusal while moved on, with nothing else kept: the reply is kept for its conversation", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    const kept = keptLatest();
    expect(kept.conversationId).toBe("a");
    expect(kept.text).toBe("Reply for Alpha");
    expect(toasts.error.join(" | ")).not.toMatch(/could not be kept/);
  });

  it("no answer while moved on (a dropped connection, or a reload cancelling it): says it may have been sent, keeps nothing, so a reload never brings it back", async () => {
    let fail: (e: unknown) => void = () => {};
    stub(() => new Promise<Response>((_, rej) => (fail = rej)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Sent reply, must not return" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => fail(new TypeError("Failed to fetch")));
    await settle();
    expect(toasts.error).toContain("Your reply in “Order for Alpha” may have been sent: the server could not be reached. Open it and check before writing it again.");
    expect(keptRaw()).not.toContain("Sent reply, must not return");
    // The reload: a fresh screen on A has an empty composer.
    cleanup();
    stub(async () => ok({ ok: true }));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("");
  });

  it("no answer on the same conversation: the reply stays on screen, is not kept, the toast says it may have been sent, and the thread is read again", async () => {
    const reads = stub(async () => { throw new TypeError("Failed to fetch"); });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    const before = reads.length;
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(toasts.error).toContain("The server could not be reached, so this reply may have been sent. Check the conversation before sending it again.");
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Reply for Alpha");
    expect(keptRaw()).not.toContain("Reply for Alpha");
    expect(reads.length).toBeGreaterThan(before);
  });

  it("back on the conversation after switching away mid-send, a refused reply comes back into the composer", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Reply for Alpha");
    const kept = keptLatest();
    expect(kept.conversationId).toBe("a");
    expect(kept.text).toBe("Reply for Alpha");
  });

  it("a screen remounted on each switch (as the app does): a refusal that ends in the old screen puts the reply into the new one", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    first.unmount();
    const onB = render(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    onB.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("");
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Reply for Alpha");
    expect(toasts.error).toContain("Couldn't send your reply in “Order for Alpha” — Closed. Your reply is kept in that conversation's reply box.");
  });

  it("a remounted screen with a reply typed afresh during the send: the refusal does not overwrite what is on screen", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "A new line" } });
    await settle();
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("A new line");
    // What is kept is what is on screen, so a reload brings back the new line, not the refused reply.
    const kept = keptLatest();
    expect(kept.text).toBe("A new line");
    // Already on that conversation: no "open it" (supervisor round 15).
    expect(toasts.error).toContain("Your earlier reply in “Order for Alpha” was not sent and is not kept: the reply you are writing there now is kept instead.");
    expect(toasts.error.join(" | ")).not.toMatch(/Open it to write it again/);
  });

  it("a send that lands in an old screen forgets only the sent reply: a reply typed afresh in the new screen stays kept", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "A new line" } });
    await settle();
    await act(async () => answer(ok({ ok: true })));
    await settle();
    const kept = keptLatest();
    expect(kept.conversationId).toBe("a");
    expect(kept.text).toBe("A new line");
  });

  it("a refusal because the sign-in ended says the one signed-out sentence, not the route's words", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(toasts.error).toContain("Couldn't send — Your sign-in has ended. Sign in again.");
  });

  it("a refusal after the agent asked the Co-Pilot again during the send keeps what is on screen, not the older reply", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Old reply" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Co-pilot draft for Bravo");
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    const kept = keptLatest();
    expect(kept.conversationId).toBe("a");
    expect(kept.text).toBe("Co-pilot draft for Bravo");
    expect(kept.ai?.original).toBe("Co-pilot draft for Bravo");
  });

  it("F3: a taken refusal while still on the conversation re-reads its thread", async () => {
    const reads = stub(async () => new Response(JSON.stringify({ error: "Someone else took this", taken: true }), { status: 409 }));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    const before = reads.length;
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(reads.length).toBeGreaterThan(before);
    expect(toasts.error).toContain("Couldn't send — Someone else took this");
  });

  it("F4: a refusal after a switch names the conversation", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect(toasts.error).toContain("Couldn't send your reply in “Order for Alpha” — Closed. Your reply is kept in that conversation's reply box.");
  });

  it("X8: a taken refusal whose thread re-read is cut off is still a refusal: the reply is kept, and nothing says the server could not be reached", async () => {
    let posted = false;
    stub(async () => { posted = true; return new Response(JSON.stringify({ error: "Someone else took this", taken: true }), { status: 409 }); }, { brokenRereadOfA: () => posted });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(toasts.error).toEqual(["Couldn't send — Someone else took this"]);
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Hello");
    const kept = keptLatest();
    expect(kept.text).toBe("Hello");
  });

  it("X4: a send that lands while a Co-Pilot draft was asked for keeps the new draft in the composer", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Old reply" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    await act(async () => answer(ok({ ok: true })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Co-pilot draft for Bravo");
  });

  it("a refusal on the same conversation says one thing only", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Closed" }), { status: 409 }));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(toasts.error).toEqual(["Couldn't send — Closed"]);
  });

  // Round 17: putting Alpha's reply back no longer costs Bravo's kept reply, so nothing is said about it.
  it("X3: back on A after B's reply was kept, a refused reply is put back and B's stays kept", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Reply for Alpha");
    expect(toasts.error.join(" | ")).not.toMatch(/no longer kept/);
    expect(keptAll().a?.text).toBe("Reply for Alpha");
    expect(keptAll().b?.text).toBe("Co-pilot draft for Bravo");
  });

  it("X9: a note sent in A, then B and back, then refused, comes back as a note", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.keyDown(window, { key: "n" });
    await settle();
    fireEvent.change(document.querySelector("textarea") as HTMLTextAreaElement, { target: { value: "Internal: check the refund" } });
    const sendBtn = screen.getAllByRole("button").find((b) => /^(Send|Add note|Post note|Save note|Add internal note)/i.test(b.textContent ?? ""));
    fireEvent.click(sendBtn!);
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    const kept = keptLatest();
    expect(kept.text).toBe("Internal: check the refund");
    expect(kept.note).toBe(true);
  });

  it("a Co-Pilot reply sent in A, then B and back, then refused, comes back with its Co-Pilot part", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Co-pilot draft for Bravo");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    await act(async () => answer(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    const kept = keptLatest();
    expect(kept.text).toBe("Co-pilot draft for Bravo");
    expect(kept.ai).toEqual({ original: "Co-pilot draft for Bravo", reasoning: "because" });
  });

  // Cross-exam round 16.
  it("R17: a gateway timeout with no sentence is no answer, not a refusal: nothing is put back or kept", async () => {
    stub(async () => new Response("<html>504 Gateway Timeout</html>", { status: 504 }));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(toasts.error).toEqual(["The server could not be reached, so this reply may have been sent. Check the conversation before sending it again."]);
    expect(keptRaw()).not.toContain("Hello");
  });

  it("R17: a gateway error whose JSON error is not a sentence (Vercel's timeout body) is no answer too", async () => {
    stub(async () => new Response(JSON.stringify({ error: { code: "504", message: "FUNCTION_INVOCATION_TIMEOUT" } }), { status: 504 }));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(toasts.error).toEqual(["The server could not be reached, so this reply may have been sent. Check the conversation before sending it again."]);
    expect(keptRaw()).not.toContain("Hello");
  });

  it("R17: a Co-Pilot draft that arrives during a send that lands is kept like any other draft", async () => {
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Old reply" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    await act(async () => answer(ok({ ok: true })));
    await settle();
    expect(keptRaw()).toContain("Co-pilot draft for Bravo");
  });

  it("R17: a Co-Pilot draft and a landing send answered in the same batch keep the draft", async () => {
    let answer: (r: Response) => void = () => {};
    let draft: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)), { copilot: () => new Promise<Response>((r) => (draft = r)) });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Old reply" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    await act(async () => {
      // The draft's answer is handled (setDraft queued) but not yet rendered when the send's answer is read.
      draft(ok({ draft: "Co-pilot draft for Bravo", reasoning: "because" }));
      for (let i = 0; i < 10; i++) await Promise.resolve();
      answer(ok({ ok: true }));
    });
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Co-pilot draft for Bravo");
  });

  it("R17: an earlier reply refused while a newer one was out comes back when the newer one lands", async () => {
    const answers: Array<(r: Response) => void> = [];
    stub(() => new Promise<Response>((r) => answers.push(r)));
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "text one" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "text two" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    // "text one" is refused in the old screen while "text two" is out: the composer holds "text two", so nothing is taken.
    await act(async () => answers[0]!(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("text two");
    await act(async () => answers[1]!(ok({ ok: true })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("text one");
    expect(toasts.error).toContain("An earlier reply in this conversation was not sent, so it is back in the composer.");
  });

  it("R17 P4: a send that lands never brings another conversation's kept reply into this composer", async () => {
    window.sessionStorage.setItem(KEPT, JSON.stringify({ b: { text: "Reply kept for Bravo", note: false, ai: null } }));
    let answer: (r: Response) => void = () => {};
    stub(() => new Promise<Response>((r) => (answer = r)));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Reply for Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    await act(async () => answer(ok({ ok: true })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("");
    expect(toasts.error.join(" | ")).not.toMatch(/back in the composer/);
    expect(keptAll().b?.text).toBe("Reply kept for Bravo");
  });

  it("R17: no answer, and the re-read thread shows the reply: the composer is cleared and it says the reply was sent", async () => {
    let dropped = false;
    const agentMsg = (id: string, body: string, note = false) => ({ ...message(id, body), authorType: "agent", authorId: "u1", isInternalNote: note });
    stub(async () => { dropped = true; throw new TypeError("Failed to fetch"); }, {
      threadOfA: () => (dropped ? [message("m1", "Message from customer Alpha"), agentMsg("m9", "Your refund is on its way")] : null),
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("");
    expect(toasts.success).toContain("Your reply was sent: it shows in the conversation.");
    expect(keptRaw()).not.toContain("Your refund is on its way");
  });

  it("R17: no answer, and the same words were already in the thread before: not taken as this reply landing", async () => {
    const agentMsg = (id: string, body: string) => ({ ...message(id, body), authorType: "agent", authorId: "u1", isInternalNote: false });
    stub(async () => { throw new TypeError("Failed to fetch"); }, {
      threadOfA: () => [message("m1", "Message from customer Alpha"), agentMsg("m0", "Thanks!")],
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Thanks!" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Thanks!");
    expect(toasts.success).toEqual([]);
  });

  it("R18: no answer, and the new message with these words is a colleague's: not taken as this reply landing", async () => {
    let dropped = false;
    const theirs = { ...message("m9", "Your refund is on its way"), authorType: "agent", authorId: "u2" };
    stub(async () => { dropped = true; throw new TypeError("Failed to fetch"); }, {
      threadOfA: () => (dropped ? [message("m1", "Message from customer Alpha"), theirs] : null),
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Your refund is on its way");
    expect(toasts.success).toEqual([]);
  });

  it.each([
    ["no answer", async () => { throw new TypeError("Failed to fetch"); }],
    ["a failure that may come after the save", async () => new Response(JSON.stringify({ error: "Couldn't confirm the message was posted.", mayHaveLanded: true }), { status: 500 })],
  ] as Array<[string, () => Promise<Response>]>)("R18: Send stays held while the thread is read again after %s, so a second press cannot post it twice", async (_label, answer) => {
    let dropped = false;
    let posts = 0;
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    stub(async () => { posts++; dropped = true; return answer(); }, {
      holdRereadOfA: () => (dropped ? held : null),
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect((screen.getByRole("button", { name: /^Send$/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(posts).toBe(1);
    await act(async () => release());
    await settle();
    expect((screen.getByRole("button", { name: /^Send$/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("R19: no answer, and the new message with these words is a note while a reply was sent: not taken as the reply landing", async () => {
    let dropped = false;
    const note = { ...message("m9", "Your refund is on its way"), authorType: "agent", authorId: "u1", isInternalNote: true };
    stub(async () => { dropped = true; throw new TypeError("Failed to fetch"); }, {
      threadOfA: () => (dropped ? [message("m1", "Message from customer Alpha"), note] : null),
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Your refund is on its way");
    expect(toasts.success).toEqual([]);
  });

  it("R19: a re-read that never answers lets Send go after a few seconds, and the reply stays to check", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let dropped = false;
      stub(async () => { dropped = true; throw new TypeError("Failed to fetch"); }, {
        holdRereadOfA: () => (dropped ? new Promise<void>(() => {}) : null),
      });
      render(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
      fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
      await settle();
      expect((screen.getByRole("button", { name: /^Send$/ }) as HTMLButtonElement).disabled).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      expect((screen.getByRole("button", { name: /^Send$/ }) as HTMLButtonElement).disabled).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(4500); });
      await settle();
      expect((screen.getByRole("button", { name: /^Send$/ }) as HTMLButtonElement).disabled).toBe(false);
      expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Your refund is on its way");
    } finally {
      vi.useRealTimers();
    }
  });

  it("R18: after no answer and no sign of it in the thread, sending the same words again asks first", async () => {
    let posts = 0;
    stub(async () => { posts++; throw new TypeError("Failed to fetch"); });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(posts).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText("This reply may already have been sent")).toBeTruthy();
    expect(posts).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/ }));
    await settle();
    expect(posts).toBe(1);
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Your refund is on its way");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /^Send again$/ }));
    await settle(); await settle();
    expect(posts).toBe(2);
  });

  it("R18: a route failure that may come after the reply was saved is read as no answer, not put back as not sent", async () => {
    stub(async () => new Response(JSON.stringify({ error: "Couldn't confirm the message was posted. Check the conversation before sending it again.", mayHaveLanded: true }), { status: 500 }));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle();
    expect(toasts.error.filter((m) => m.startsWith("Couldn't send"))).toEqual([]);
    expect(toasts.error).toContain("The server could not confirm this reply was saved, so it may have been sent. Check the conversation before sending it again.");
    expect(keptRaw()).not.toContain("Your refund is on its way");
  });

  // Shared start for the two tests below: "text one" refused in an old screen while "text two" is out from a new one.
  async function earlierKeptWhileSecondOut(answers: Array<(r: Response) => void>, second: () => Promise<Response>) {
    let n = 0;
    stub(() => (n++ === 0 ? new Promise<Response>((r) => answers.push(r)) : second()));
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "text one" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "text two" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    await act(async () => answers[0]!(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect(keptAll().a?.text).toBe("text one");
  }

  it("R17: a second reply refused after the agent typed a third: both refusals are said, and only the third is kept", async () => {
    const answers: Array<(r: Response) => void> = [];
    let refuse: (r: Response) => void = () => {};
    await earlierKeptWhileSecondOut(answers, () => new Promise<Response>((r) => (refuse = r)));
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "text three" } });
    await settle();
    await act(async () => refuse(new Response(JSON.stringify({ error: "Closed" }), { status: 409 })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("text three");
    expect(toasts.error).toContain("The reply that was not sent is not kept: what you typed since is in the composer, and that is kept instead.");
    expect(toasts.error).toContain("An earlier reply in this conversation was not sent either. It is no longer kept, because the composer holds another reply. Write it again if it is still needed.");
    expect(keptAll().a?.text).toBe("text three");
  });

  it("R17: no answer for the second reply: the earlier refused reply is said to be no longer kept, and is not", async () => {
    const answers: Array<(r: Response) => void> = [];
    let drop: (e: Error) => void = () => {};
    await earlierKeptWhileSecondOut(answers, () => new Promise<Response>((_r, rej) => (drop = rej)));
    // The connection drops for the second send: no answer. The maybe-sent reply stays on screen.
    await act(async () => drop(new TypeError("Failed to fetch")));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("text two");
    expect(toasts.error).toContain("An earlier reply in this conversation was not sent either. It is no longer kept, because the composer holds another reply. Write it again if it is still needed.");
    // A reload brings back neither: "text one" was dropped as the toast said, "text two" may have been sent.
    expect(keptRaw()).not.toContain("text one");
    expect(keptRaw()).not.toContain("text two");
  });
});
