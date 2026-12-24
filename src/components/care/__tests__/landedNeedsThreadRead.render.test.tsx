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


describe("a reply with no answer is matched only to a NEW message", () => {
  it("a thread that had not loaded when Send was pressed: the agent's OLD identical reply is not taken as this one landing", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      const url = String(u);
      if (init?.method === "POST" && url.endsWith("/messages")) throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha")] });
      if (url === "/api/care/agent/conversations/a") {
        reads++;
        // First open: the read fails (flaky connection). Later: the thread, which holds yesterday's reply by this agent.
        if (reads === 1) return new Response(JSON.stringify({ error: "x" }), { status: 503 });
        return ok({ messages: [
          message("m1", "Message from customer Alpha"),
          { id: "old", authorType: "agent", authorId: "u1", body: "Thank you!", isInternalNote: false, createdAt: "2026-12-14T00:00:00Z" },
        ] });
      }
      if (url.endsWith("/events")) return ok({ events: [] });
      return ok({});
    }));
    render(<ConversationsApp initialId="a" />);
    await settle(); await settle();
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Thank you!" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    await settle(); await settle(); await settle();
    // Nothing new landed: the reply must still be in the composer, and nobody may be told it was sent.
    expect(toasts.success).not.toContain("Your reply was sent: it shows in the conversation.");
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Thank you!");
  });
});
