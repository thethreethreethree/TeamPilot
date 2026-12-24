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


// Cross-exam round 21: ConversationsApp.tsx send() clears the "may already have been sent" record as soon as the agent
// presses "Send again" (line ~1580), before the second send is known to have landed. A second send that is REFUSED
// (signed out, a colleague took it) puts the words back with the record gone, so the next press sends them without the
// question, although the first, unanswered send may still have reached the customer.
describe("the question survives a re-send that was refused", () => {
  it("no answer, Send again, refused for a sign-in that ended: the next Send still asks", async () => {
    let n = 0;
    const posts = stub({
      post: () => (++n === 1 ? noAnswer() : Promise.resolve(new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }))),
      thread: () => [message("m1", "Message from customer Alpha")],
    });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await sendWords("Your refund is on its way");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.getByText("This reply may already have been sent")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await settle(); await settle(); await settle();
    expect(posts.length).toBe(2);
    // Refused before posting; the words are back in the composer. The first send is still unconfirmed.
    expect((screen.getByLabelText(/Cmd\/Ctrl\+Enter to send\./) as HTMLTextAreaElement).value).toBe("Your refund is on its way");
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle();
    expect(screen.queryByText("This reply may already have been sent")).toBeTruthy();
    expect(posts.length).toBe(2);
  });
});
