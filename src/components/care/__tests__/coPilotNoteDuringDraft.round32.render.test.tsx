// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, act } from "@testing-library/react";

/**
 * Supervisor round 32, broken 1: the note toggle stays live while Co-pilot drafts. An agent who switched to Internal
 * note and typed during the draft had those words put back in Reply mode, and one ⌘Enter posted the internal note to
 * the customer. Words put back keep the mode they were typed in.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("../ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { ConversationsApp } from "../ConversationsApp";

const convo = {
  id: "a", companyId: "c1", status: "open", priority: "normal", subject: "Order for Alpha", assignedAgentId: null, aiResponding: false,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z",
};
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const AI = "Co-Pilot reply for Alpha";
const NOTE_LABEL = "Internal note. Cmd/Ctrl+Enter to send.";
let posted: Array<Record<string, unknown>> = [];
let land: () => void = () => {};

beforeEach(() => {
  window.sessionStorage.clear();
  posted = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) { posted.push(JSON.parse(String(init.body))); return ok({ ok: true }); }
    if (init?.method === "POST" && url.endsWith("/co-pilot")) {
      await new Promise<void>((r) => { land = r; });
      return ok({ draft: AI, reasoning: "They asked twice" });
    }
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo] });
    if (url === "/api/care/agent/conversations/a") {
      return ok({ messages: [{ id: "m1", authorType: "customer", authorId: null, body: "Message from customer Alpha", isInternalNote: false, createdAt: "2026-12-15T00:00:00Z" }] });
    }
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Care inbox: a note typed while Co-pilot drafts", () => {
  it("comes back as a note and is posted as a note", async () => {
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: "AI Co-pilot" }));
    fireEvent.click(screen.getByRole("button", { name: "Internal note" }));
    fireEvent.change(screen.getByLabelText(NOTE_LABEL), { target: { value: "INTERNAL: customer is abusive" } });
    await act(async () => { land(); });
    await waitFor(() => expect((screen.getByPlaceholderText("Type your reply… (Cmd/Ctrl+Enter to send)") as HTMLTextAreaElement).value).toBe(AI));
    fireEvent.click(screen.getByRole("button", { name: "Put back what you typed" }));
    const back = screen.getByLabelText(NOTE_LABEL) as HTMLTextAreaElement;
    expect(back.value).toBe("INTERNAL: customer is abusive");
    fireEvent.keyDown(back, { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.isInternalNote).toBe(true);
  });
});
