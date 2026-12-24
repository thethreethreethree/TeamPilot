// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Cross-exam round 11 (2026-12-24): what the agent can still do while a reply is sending — switch mode, press R or N,
 * ask the Co-Pilot again, open another conversation — must never bring a sent reply back, turn a note into a customer
 * reply, or put one conversation's messages under another's header.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("../ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("../ResolutionCaptureModal", () => ({
  ResolutionCaptureModal: ({ open, conversationId }: { open: boolean; conversationId: string }) => (open ? <div>Resolve modal for {conversationId}</div> : null),
}));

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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });

let posts = 0; let copilots = 0;
function stub(post: () => Promise<Response>, patch?: () => Promise<Response>) {
  posts = 0; copilots = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) { posts++; return post(); }
    if (init?.method === "PATCH") return patch ? patch() : ok({});
    if (url.endsWith("/co-pilot")) { copilots++; return copilots === 1 ? ok({ draft: "Draft from AI", reasoning: "because" }) : new Promise<Response>(() => {}); }
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: [message("m1", "Message from customer Alpha")] });
    if (url === "/api/care/agent/conversations/b") return ok({ messages: [message("m2", "Message from customer Bravo")] });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
}

describe("Care inbox — while a reply is sending", () => {
  it("X1 toggling note mode during an in-flight send, then switching, does not bring the sent reply back", async () => {
    let answer: (r: Response) => void = () => {};
    const p = new Promise<Response>((r) => (answer = r));
    stub(() => p);
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    // agent flips to Internal note while the send is in flight (button not disabled)
    fireEvent.click(screen.getByRole("button", { name: /Internal note/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(ok({ ok: true })));
    await settle();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    const ta = (document.querySelector("textarea") as HTMLTextAreaElement) as HTMLTextAreaElement;
    expect(ta.value).toBe("");
  });

  it("X2 a claim answered after a switch does not show A's messages under B", async () => {
    let answer: (r: Response) => void = () => {};
    const p = new Promise<Response>((r) => (answer = r));
    stub(() => Promise.resolve(ok({})), () => p);
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /Take over/ }));
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(ok({ conversation: { ...convo("a", "Order for Alpha"), assignedAgentId: "u1" } })));
    await settle();
    expect(screen.queryByText("Message from customer Alpha")).toBeNull();
  });

  it("X3 double click / Send then Send & Resolve posts once", async () => {
    let answer: (r: Response) => void = () => {};
    const p = new Promise<Response>((r) => (answer = r));
    stub(() => p);
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Hello" } });
    const send = screen.getByRole("button", { name: /^Send$/ });
    fireEvent.click(send); fireEvent.click(send);
    fireEvent.click(screen.getByRole("button", { name: /Send & Resolve/ }));
    fireEvent.keyDown((document.querySelector("textarea") as HTMLTextAreaElement), { key: "Enter", ctrlKey: true });
    await act(async () => answer(ok({ ok: true })));
    await settle();
    expect(posts).toBe(1);
    expect(screen.queryByText(/Resolve modal for/)).toBeNull();
  });

  it("X4 a send with no answer leaves the reply on screen but never keeps it (it may have been sent), with no unhandled rejection", async () => {
    stub(() => Promise.reject(new TypeError("Failed to fetch")));
    const errs: unknown[] = [];
    const h = (e: PromiseRejectionEvent) => { errs.push(e.reason); e.preventDefault(); };
    window.addEventListener("unhandledrejection", h);
    const onUnh = (r: unknown) => errs.push(r);
    process.on("unhandledRejection", onUnh);
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Thrown" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    window.removeEventListener("unhandledrejection", h);
    process.off("unhandledRejection", onUnh);
    expect(((document.querySelector("textarea") as HTMLTextAreaElement) as HTMLTextAreaElement).value).toBe("Thrown");
    expect(keptRaw()).not.toContain("Thrown");
    expect(errs).toHaveLength(0);
  });

  it("X5 R key during an in-flight note send, then switch, does not bring the note back as a customer reply", async () => {
    let answer: (r: Response) => void = () => {};
    const p = new Promise<Response>((r) => (answer = r));
    stub(() => p);
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /Internal note/ }));
    fireEvent.change((document.querySelector("textarea") as HTMLTextAreaElement), { target: { value: "Customer is rude, consider refund denial" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.keyDown(document.body, { key: "r" });
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(ok({ ok: true })));
    await settle();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    const ta = (document.querySelector("textarea") as HTMLTextAreaElement) as HTMLTextAreaElement;
    expect(ta.value).toBe("");
  });

  it("X6 a refused internal note, after a switch and back, returns as a note", async () => {
    let answer: (r: Response) => void = () => {};
    const p = new Promise<Response>((r) => (answer = r));
    stub(() => p);
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /Internal note/ }));
    fireEvent.change((document.querySelector("textarea") as HTMLTextAreaElement), { target: { value: "Private: VIP, be careful" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(new Response(JSON.stringify({ error: "nope" }), { status: 500 })));
    await settle();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    const ta = document.querySelector("textarea") as HTMLTextAreaElement;
    expect(ta.value).toBe("Private: VIP, be careful");
    expect(ta.placeholder).toMatch(/Internal note/);
  });

  it("X7 a taken refusal answered after a switch does not show A's messages under B", async () => {
    let answer: (r: Response) => void = () => {};
    const p = new Promise<Response>((r) => (answer = r));
    stub(() => p);
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change((document.querySelector("textarea") as HTMLTextAreaElement), { target: { value: "Hi" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(new Response(JSON.stringify({ error: "taken", taken: true }), { status: 409 })));
    await settle();
    expect(screen.queryByText("Message from customer Alpha")).toBeNull();
    expect(screen.getByText("Message from customer Bravo")).toBeTruthy();
  });

  it("X8 clicking Co-pilot during an in-flight send of a Co-pilot draft, then switching, does not bring the sent reply back", async () => {
    let answer: (r: Response) => void = () => {};
    const p = new Promise<Response>((r) => (answer = r));
    stub(() => p);
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("Draft from AI");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(ok({ ok: true })));
    await settle();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("");
  });

  it("X9 a mode change during a send, then the tab leaves before any answer: the reply does not come back to be sent again", async () => {
    stub(() => new Promise<Response>(() => {}));
    const first = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Your refund is on its way" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Internal note/ }));
    await settle();
    expect((window.sessionStorage.getItem(KEPT))).toBeNull();
    first.unmount();
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await settle();
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("");
  });

  it("X10 after a refused send, what the agent types next is kept again", async () => {
    stub(() => Promise.resolve(new Response(JSON.stringify({ error: "nope" }), { status: 500 })));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "First try" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(keptLatest()?.text).toBe("First try");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "First try, reworded" } });
    await settle();
    expect(keptLatest()?.text).toBe("First try, reworded");
  });
});
