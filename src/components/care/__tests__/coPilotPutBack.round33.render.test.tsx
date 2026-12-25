// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, act } from "@testing-library/react";

/**
 * 2026-12-25. Two ways the words a Co-pilot draft and the agent traded could be lost:
 * opening another conversation and coming back dropped "Put back what you typed" (the kept reply came back as the
 * draft alone), and putting the agent's words back over an edited draft threw the edits away. Each conversation now
 * keeps its own offer, and putting back offers what it replaced in turn, with the draft's provenance.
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
const AI = "Co-Pilot reply for Alpha";
const BOX = "Type your reply… (Cmd/Ctrl+Enter to send)";
let posted: Array<Record<string, unknown>> = [];
let holdPost: ((r: Response) => void) | null = null;
let pendPost = false;

beforeEach(() => {
  window.sessionStorage.clear();
  posted = [];
  holdPost = null;
  pendPost = false;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) {
      posted.push(JSON.parse(String(init.body)));
      if (pendPost) return new Promise<Response>((r) => { holdPost = r; });
      return ok({ ok: true });
    }
    if (init?.method === "POST" && url.endsWith("/co-pilot")) return ok({ draft: AI, reasoning: "They asked twice" });
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
    if (url === "/api/care/agent/conversations/a") return ok({ messages: [message("m1", "Message from customer Alpha")] });
    if (url === "/api/care/agent/conversations/b") return ok({ messages: [message("m2", "Message from customer Bravo")] });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const box = () => screen.getByPlaceholderText(BOX) as HTMLTextAreaElement;
async function draftOver(mine: string) {
  await screen.findByText("Message from customer Alpha");
  fireEvent.change(box(), { target: { value: mine } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "AI Co-pilot" })); });
  await waitFor(() => expect(box().value).toBe(AI));
}

describe("Care inbox: putting back around a Co-pilot draft", () => {
  it("opening another conversation and coming back still offers the agent's words", async () => {
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await draftOver("Mine for Alpha");
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    expect(screen.queryByRole("button", { name: "Put back what you typed" })).toBeNull();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect(box().value).toBe(AI));
    fireEvent.click(screen.getByRole("button", { name: "Put back what you typed" }));
    expect(box().value).toBe("Mine for Alpha");
  });

  it("putting the words back over an edited draft offers the edited draft back, and it is sent as the Co-pilot's", async () => {
    render(<ConversationsApp initialId="a" />);
    await draftOver("Mine for Alpha");
    fireEvent.change(box(), { target: { value: `${AI}, edited` } });
    fireEvent.click(screen.getByRole("button", { name: "Put back what you typed" }));
    expect(box().value).toBe("Mine for Alpha");
    expect(screen.getByText("Your words replaced the Co-pilot draft.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put back the Co-pilot draft" }));
    expect(box().value).toBe(`${AI}, edited`);
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.body).toBe(`${AI}, edited`);
    expect(posted[0]!.aiDraft).toBe(AI);
    expect(posted[0]!.aiReasoning).toBe("They asked twice");
  });

  // Cross-exam round 34, D8: a Co-pilot reply sent while the agent was in another conversation left its offer behind.
  it("a reply that is sent while another conversation is open leaves no offer to put stale words back", async () => {
    pendPost = true;
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await draftOver("Mine for Alpha");
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    await act(async () => { holdPost?.(ok({ ok: true })); });
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    expect(screen.queryByRole("button", { name: "Put back what you typed" })).toBeNull();
    expect(screen.queryByText("The Co-pilot draft replaced what you typed.")).toBeNull();
  });

  // Cross-exam round 34 survivor (CA restoreStoresPerConv): the offer made by putting words back is kept for that
  // conversation too, so a switch away and back still offers the Co-pilot draft.
  it("after putting the words back, opening another conversation and coming back still offers the Co-pilot draft", async () => {
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await draftOver("Mine for Alpha");
    fireEvent.click(screen.getByRole("button", { name: "Put back what you typed" }));
    expect(box().value).toBe("Mine for Alpha");
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    expect(screen.queryByRole("button", { name: "Put back the Co-pilot draft" })).toBeNull();
    rerender(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await waitFor(() => expect(box().value).toBe("Mine for Alpha"));
    fireEvent.click(screen.getByRole("button", { name: "Put back the Co-pilot draft" }));
    expect(box().value).toBe(AI);
  });
});
