// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

/**
 * Audit 2026-12-15: messages are one shared list. Opening conversation B kept A's messages on screen, and when B's
 * read failed they stayed there under B's header — an agent could read and answer the wrong customer's words. A
 * switch now clears the thread first, and a failed open says so with a retry.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));

vi.mock("../ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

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
});

describe("Care inbox — switching conversations", () => {
  it("a failed open of B never shows A's messages; it says the conversation couldn't be opened", async () => {
    let bFails = true;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
      if (url === "/api/care/agent/conversations/a") return ok({ messages: [message("m1", "Message from customer Alpha")] });
      if (url === "/api/care/agent/conversations/b") return bFails ? new Response("{}", { status: 500 }) : ok({ messages: [message("m2", "Message from customer Bravo")] });
      if (url.endsWith("/events")) return ok({ events: [] });
      return ok({});
    }));
    const { rerender } = render(<ConversationsApp initialId="a" />);
    expect(await screen.findByText("Message from customer Alpha")).toBeTruthy();
    rerender(<ConversationsApp initialId="b" />);
    await waitFor(() => expect(screen.getByText(/Couldn.t open this conversation/)).toBeTruthy());
    expect(screen.queryByText("Message from customer Alpha")).toBeNull();
    bFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Message from customer Bravo")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t open this conversation/)).toBeNull();
  });
});
