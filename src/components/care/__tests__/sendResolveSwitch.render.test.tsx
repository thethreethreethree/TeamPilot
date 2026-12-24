// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, act } from "@testing-library/react";

/**
 * Cross-exam round 10 (2026-12-24): Send & Resolve opened Resolve for whatever conversation was on screen when the
 * send answered, so moving on before the answer offered to resolve the next customer's conversation. It now opens only
 * when the conversation it sent to is still open.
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

const convo = (id: string, subject: string) => ({
  id, companyId: "c1", status: "open", priority: "normal", subject, assignedAgentId: null, aiResponding: false,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z",
});
const message = (id: string, body: string) => ({ id, authorType: "customer", authorId: null, body, isInternalNote: false, createdAt: "2026-12-15T00:00:00Z" });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

function stub(postAnswer: Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) return postAnswer;
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: [message("m1", "Message from customer Alpha")] });
    if (url === "/api/care/agent/conversations/b") return ok({ messages: [message("m2", "Message from customer Bravo")] });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
}

describe("Care inbox — Send & Resolve", () => {
  it("opens Resolve for the conversation it sent to when that one is still open", async () => {
    stub(Promise.resolve(ok({ ok: true })));
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText("Type your reply… (Cmd/Ctrl+Enter to send)"), { target: { value: "Done" } });
    fireEvent.click(screen.getByRole("button", { name: /Send & Resolve/ }));
    expect(await screen.findByText("Resolve modal for a")).toBeTruthy();
  });

  it("never opens Resolve on the next conversation when the agent moved on before the answer", async () => {
    let answer: (r: Response) => void = () => {};
    stub(new Promise<Response>((r) => (answer = r)));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText("Type your reply… (Cmd/Ctrl+Enter to send)"), { target: { value: "Done" } });
    fireEvent.click(screen.getByRole("button", { name: /Send & Resolve/ }));
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => answer(ok({ ok: true })));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    await waitFor(() => expect(screen.getByText("Message from customer Bravo")).toBeTruthy());
    expect(screen.queryByText(/Resolve modal for/)).toBeNull();
  });
});
