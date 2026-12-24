// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, act } from "@testing-library/react";

/**
 * Supervisor review round 9 (2026-12-24): a session ended on another device sends this tab to sign-in within one inbox
 * poll, and the reply being typed was lost. It is now kept for its own conversation and put back there — never in
 * another conversation, and never as a customer reply when it was an internal note.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("../ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { ConversationsApp } from "../ConversationsApp";

// The kept replies, one per conversation (cross-exam round 17). keptLatest is the most recently kept one.
const KEPT = "care:reply-drafts.v2";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const keptAll = (): Record<string, any> => JSON.parse(window.sessionStorage.getItem(KEPT) ?? "{}");
const keptLatest = () => {
  const all = keptAll();
  const ids = Object.keys(all);
  const id = ids[ids.length - 1];
  return id ? { conversationId: id, ...all[id] } : {};
};


const convo = (id: string, subject: string) => ({
  id, companyId: "c1", status: "open", priority: "normal", subject, assignedAgentId: null, aiResponding: false,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z",
});
const message = (id: string, body: string) => ({ id, authorType: "customer", authorId: null, body, isInternalNote: false, createdAt: "2026-12-15T00:00:00Z" });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const REPLY = "Type your reply… (Cmd/Ctrl+Enter to send)";
const NOTE = "Internal note — agent-only, customer never sees this…";
let posted: unknown[] = [];
// A send can be held open to answer later: postGate is resolved with the answer the POST should give.
let postGate: null | { wait: Promise<Response>; answer: (r: Response) => void } = null;
const holdPosts = () => {
  let answer: (r: Response) => void = () => {};
  const wait = new Promise<Response>((r) => (answer = r));
  postGate = { wait, answer };
  return postGate;
};

beforeEach(() => {
  window.sessionStorage.clear();
  posted = [];
  postGate = null;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) {
      posted.push(JSON.parse(String(init.body)));
      return postGate ? postGate.wait : ok({ ok: true });
    }
    if (init?.method === "POST" && url.endsWith("/co-pilot")) return ok({ draft: "Co-Pilot reply for Alpha", reasoning: "They asked twice about the refund" });
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: [message("m1", "Message from customer Alpha")] });
    if (url === "/api/care/agent/conversations/b") return ok({ messages: [message("m2", "Message from customer Bravo")] });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Care inbox — the reply being typed survives a sign-in", () => {
  it("is put back when the same conversation opens again after the tab left", async () => {
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(REPLY), { target: { value: "Your refund is on its way" } });
    first.unmount(); // the tab leaves for sign-in
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect((screen.getByPlaceholderText(REPLY) as HTMLTextAreaElement).value).toBe("Your refund is on its way"));
  });

  it("never appears in another conversation, and comes back in its own", async () => {
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(REPLY), { target: { value: "For Alpha only" } });
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect((screen.getByPlaceholderText(REPLY) as HTMLTextAreaElement).value).toBe("");
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect((screen.getByPlaceholderText(REPLY) as HTMLTextAreaElement).value).toBe("For Alpha only"));
  });

  it("an internal note comes back as an internal note, never as a customer reply", async () => {
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /Internal note/ }));
    fireEvent.change(screen.getByPlaceholderText(NOTE), { target: { value: "Customer was rude, escalate" } });
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect((screen.getByPlaceholderText(NOTE) as HTMLTextAreaElement).value).toBe("Customer was rude, escalate"));
    expect(screen.queryByPlaceholderText(REPLY)).toBeNull();
  });

  it("is forgotten once sent", async () => {
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    const box = screen.getByPlaceholderText(REPLY);
    fireEvent.change(box, { target: { value: "Sent already" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    await waitFor(() => expect((screen.getByPlaceholderText(REPLY) as HTMLTextAreaElement).value).toBe(""));
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect((screen.getByPlaceholderText(REPLY) as HTMLTextAreaElement).value).toBe("");
  });
});

// Cross-exam round 10 (2026-12-24): a reply sent while the agent moved on came back to be sent again, and the late
// answer cleared the next conversation's typing and showed the sent conversation's messages under its header.
describe("Care inbox — a reply that was sent never comes back", () => {
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  const box = (ph = REPLY) => screen.getByPlaceholderText(ph) as HTMLTextAreaElement;

  it("sent, then the agent opens the next one before the answer: nothing comes back, the next one keeps its typing and its own messages", async () => {
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "Refund issued" } });
    const gate = holdPosts();
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await settle();
    fireEvent.change(box(), { target: { value: "Started for Bravo" } });
    await act(async () => gate.answer(ok({ ok: true })));
    await settle();
    expect(box().value).toBe("Started for Bravo");
    expect(screen.getByText("Message from customer Bravo")).toBeTruthy();
    expect(screen.queryByText("Message from customer Alpha")).toBeNull();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    expect(box().value).toBe("");
  });

  it("sent, then the page is left before the answer: nothing comes back on return", async () => {
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "Refund issued 2" } });
    const gate = holdPosts();
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    first.unmount();
    await act(async () => gate.answer(ok({ ok: true })));
    postGate = null;
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    expect(box().value).toBe("");
  });

  it("a send that is refused keeps the reply for its conversation", async () => {
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "Not sent yet" } });
    const gate = holdPosts();
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    await act(async () => gate.answer(new Response(JSON.stringify({ error: "A colleague took it" }), { status: 409 })));
    await settle();
    expect(box().value).toBe("Not sent yet");
    first.unmount();
    postGate = null;
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect(box().value).toBe("Not sent yet"));
  });

  it("a send refused after the agent moved on and typed elsewhere keeps that other reply, and its own", async () => {
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "For Alpha" } });
    const gate = holdPosts();
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await settle();
    fireEvent.change(box(), { target: { value: "For Bravo" } });
    await act(async () => gate.answer(new Response(JSON.stringify({ error: "x" }), { status: 500 })));
    await settle();
    expect(box().value).toBe("For Bravo");
    // One per conversation (round 17): Bravo's stays, and Alpha's refused reply is kept for Alpha too.
    expect(keptAll().b).toEqual({ text: "For Bravo", note: false, ai: null });
    expect(keptAll().a).toEqual({ text: "For Alpha", note: false, ai: null });
  });

  it("typed as a reply, then switched to a note: it comes back as a note", async () => {
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "Only for the team" } });
    fireEvent.click(screen.getByRole("button", { name: /Internal note/ }));
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect(box(NOTE).value).toBe("Only for the team"));
    expect(screen.queryByPlaceholderText(REPLY)).toBeNull();
  });

  it("spaces typed in another conversation do not replace the kept reply", async () => {
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "Keep me" } });
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await settle();
    fireEvent.change(box(), { target: { value: "   " } });
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect(box().value).toBe("Keep me"));
  });

  describe("a Co-Pilot draft that comes back is still sent as one (supervisor round 10)", () => {
    const coPilot = async () => {
      fireEvent.click(screen.getByRole("button", { name: "AI Co-pilot" }));
      await waitFor(() => expect(box().value).toBe("Co-Pilot reply for Alpha"));
    };
    const send = async () => {
      fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
      await waitFor(() => expect(posted).toHaveLength(1));
    };
    it("after a switch away and back", async () => {
      const { rerender } = render(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      await coPilot();
      rerender(<ConversationsApp initialId="b" />);
      await screen.findByText("Message from customer Bravo");
      await settle();
      rerender(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      await waitFor(() => expect(box().value).toBe("Co-Pilot reply for Alpha"));
      await send();
      expect(posted[0]).toMatchObject({ body: "Co-Pilot reply for Alpha", aiDraft: "Co-Pilot reply for Alpha", aiReasoning: "They asked twice about the refund" });
    });
    it("after a sign-in, edited before it left: the edit is sent with the Co-Pilot's original", async () => {
      const first = render(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      await coPilot();
      fireEvent.change(box(), { target: { value: "Co-Pilot reply for Alpha, with my edit" } });
      first.unmount();
      render(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      await waitFor(() => expect(box().value).toBe("Co-Pilot reply for Alpha, with my edit"));
      await send();
      expect(posted[0]).toMatchObject({ body: "Co-Pilot reply for Alpha, with my edit", aiDraft: "Co-Pilot reply for Alpha", aiReasoning: "They asked twice about the refund" });
    });
    it("a refused send keeps it a Co-Pilot draft", async () => {
      const first = render(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      await coPilot();
      const gate = holdPosts();
      await send();
      await act(async () => { gate.answer(new Response(JSON.stringify({ error: "nope" }), { status: 500 })); });
      await waitFor(() => expect(keptLatest()?.ai).toEqual({ original: "Co-Pilot reply for Alpha", reasoning: "They asked twice about the refund" }));
      first.unmount();
    });
    it("a reply the agent wrote alone comes back with no Co-Pilot part", async () => {
      const first = render(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      fireEvent.change(box(), { target: { value: "All mine" } });
      first.unmount();
      render(<ConversationsApp initialId="a" />);
      await screen.findByText("Message from customer Alpha");
      await waitFor(() => expect(box().value).toBe("All mine"));
      await send();
      expect(posted[0]).not.toHaveProperty("aiDraft");
    });
  });
});
