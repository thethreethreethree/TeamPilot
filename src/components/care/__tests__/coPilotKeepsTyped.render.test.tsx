// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

/**
 * Supervisor round 30: AI Co-pilot replaced a reply the agent had typed, and the agent's words could not come back.
 * The draft still replaces it (so the learning record of an edited draft stays true), and the agent's words are kept
 * to put back.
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
const REPLY = "Type your reply… (Cmd/Ctrl+Enter to send)";
const AI = "Co-Pilot reply for Alpha";
let posted: Array<Record<string, unknown>> = [];
let dropPost = false;
let graded = false;
const COUNTS = { positive: { acknowledged: 0, answered: 0, next_step: 0 }, risks: { unsupported_absolutes: 1, fabricated_specifics: 0, empty_filler: 0 }, reason_internal: "" };

beforeEach(() => {
  window.sessionStorage.clear();
  posted = [];
  dropPost = false;
  graded = false;
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST" && url.endsWith("/messages")) {
      posted.push(JSON.parse(String(init.body)));
      if (dropPost) throw new TypeError("Failed to fetch");
      return ok({ ok: true });
    }
    if (init?.method === "POST" && url.endsWith("/co-pilot")) return ok({ draft: AI, reasoning: "They asked twice about the refund" });
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
    if (url === "/api/care/agent/conversations/a") {
      // Once the reply was posted, the thread shows it, written by this agent.
      const sent = posted.map((p, i) => ({ id: `s${i}`, authorType: "agent", authorId: "u1", body: String(p.body), isInternalNote: false, createdAt: "2026-12-15T00:01:00Z" }));
      const earlier = graded ? [{ id: "g1", authorType: "agent", authorId: "u1", body: "An earlier reply", isInternalNote: false, createdAt: "2026-12-15T00:00:30Z", coachCounts: COUNTS }] : [];
      return ok({ messages: [message("m1", "Message from customer Alpha"), ...earlier, ...sent] });
    }
    if (url === "/api/care/agent/conversations/b") return ok({ messages: [message("m2", "Message from customer Bravo")] });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const box = () => screen.getByPlaceholderText(REPLY) as HTMLTextAreaElement;
const coPilot = async () => {
  fireEvent.click(screen.getByRole("button", { name: "AI Co-pilot" }));
  await waitFor(() => expect(box().value).toBe(AI));
};
const putBack = () => screen.queryByRole("button", { name: "Put back what you typed" });

describe("Care inbox: Co-pilot keeps what the agent typed", () => {
  it("offers the agent's words back, and puts them back as their own reply", async () => {
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "My own careful reply to Alpha" } });
    await coPilot();
    expect(screen.getByText(/replaced what you typed/)).toBeTruthy();
    fireEvent.click(putBack()!);
    expect(box().value).toBe("My own careful reply to Alpha");
    expect(putBack()).toBeNull();
    // Sent as the agent's reply, not as an edited Co-pilot draft.
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.body).toBe("My own careful reply to Alpha");
    expect(posted[0]!.aiDraft).toBeUndefined();
  });

  it("a note the draft replaced goes back as a note, never as a reply to the customer (supervisor round 31)", async () => {
    graded = true;
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: "Internal note" }));
    const note = screen.getByLabelText("Internal note. Cmd/Ctrl+Enter to send.") as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: "INTERNAL: customer is abusive" } });
    // The follow-up offer under a graded reply shows in note mode too, and its draft switches the composer to Reply.
    fireEvent.click(await screen.findByRole("button", { name: /Want a follow-up draft/ }));
    await waitFor(() => expect(box().value).toBe(AI));
    fireEvent.click(putBack()!);
    const back = screen.getByLabelText("Internal note. Cmd/Ctrl+Enter to send.") as HTMLTextAreaElement;
    expect(back.value).toBe("INTERNAL: customer is abusive");
    fireEvent.keyDown(back, { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.isInternalNote).toBe(true);
  });

  it("offers nothing when the composer was empty", async () => {
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    await coPilot();
    expect(putBack()).toBeNull();
  });

  it("is gone once the Co-pilot draft is sent", async () => {
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "Mine" } });
    await coPilot();
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.aiDraft).toBe(AI);
    await waitFor(() => expect(putBack()).toBeNull());
  });

  it("is gone once a Co-pilot draft with no answer is found in the thread", async () => {
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "Mine" } });
    await coPilot();
    dropPost = true;
    fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
    await waitFor(() => expect(box().value).toBe(""));
    expect(putBack()).toBeNull();
  });

  it("never offers one conversation's words in another", async () => {
    const { rerender } = render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(box(), { target: { value: "For Alpha only" } });
    await coPilot();
    rerender(<ConversationsApp initialId="b" />);
    await screen.findByText("Message from customer Bravo");
    expect(putBack()).toBeNull();
  });
});
