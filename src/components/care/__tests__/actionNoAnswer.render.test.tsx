// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * C.A.R.E inbox writes whose answer was lost (sweep 2026-12-26). A conversation action (Take over, status, assign …)
 * and a bulk action set the conversation to a state, so the toast says the change may or may not have been applied and
 * that applying it again is safe, instead of "Couldn't reach the server" (untrue when the request got there). A gateway
 * page with no sentence says the same; a refusal with a sentence keeps the route's words. Co-pilot, which saves
 * nothing, had no catch at all: a dropped connection now says no reply came back and leaves the composer as it was.
 */
const toasts = vi.hoisted(() => ({ error: [] as string[] }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("@/components/care/ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: (m: string) => toasts.error.push(m), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/care/ResolutionCaptureModal", () => ({ ResolutionCaptureModal: () => null }));
// Expert: bulk select is an Expert-tier action (the checkbox is hidden in Standard).
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ mode: "expert", isStandard: false, isExpert: true, loaded: true, setMode: async () => {}, toggle: async () => {} }),
}));

import { ConversationsApp } from "../ConversationsApp";

const convo = (id: string, subject: string) => ({
  id, companyId: "c1", status: "open", priority: "normal", subject, assignedAgentId: null, aiResponding: true,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z", tags: [],
});
const message = (id: string, body: string) => ({ id, authorType: "customer", authorId: null, body, isInternalNote: false, createdAt: "2026-12-15T00:00:00Z" });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const PH = "Type your reply… (Cmd/Ctrl+Enter to send)";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); toasts.error.length = 0; });

const ACTION = "The server did not answer, so the change may or may not have been applied. Applying it again is safe.";
const BULK = "The server did not answer, so the change may or may not have been applied to the selected conversations. Applying it again is safe.";

function stub(write: { patch?: () => Promise<Response>; bulk?: () => Promise<Response>; copilot?: () => Promise<Response> }) {
  const sent: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "PATCH") { sent.push("PATCH"); return write.patch!(); }
    if (url.endsWith("/bulk")) { sent.push("BULK"); return write.bulk!(); }
    if (url.endsWith("/co-pilot")) return write.copilot ? write.copilot() : ok({ draft: "x" });
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo("a", "Order for Alpha"), convo("b", "Order for Bravo")] });
    if (url === "/api/care/agent/conversations/a") return ok({ conversation: convo("a", "Order for Alpha"), messages: [message("m1", "Message from customer Alpha")] });
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
  return sent;
}

describe("C.A.R.E inbox: a conversation action with no answer", () => {
  it("Take over with a dropped connection says it may or may not have been applied, and Take over can be pressed again", async () => {
    const sent = stub({ patch: async () => { throw new TypeError("Failed to fetch"); } });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /Take over/ }));
    await settle();
    expect(toasts.error).toEqual([ACTION]);
    expect(sent).toEqual(["PATCH"]);
    expect((screen.getByRole("button", { name: /Take over/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a gateway page with no sentence says the same", async () => {
    stub({ patch: async () => new Response("<html>502</html>", { status: 502 }) });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /Take over/ }));
    await settle();
    expect(toasts.error).toEqual([ACTION]);
  });

  it("a refusal with a sentence keeps the route's words", async () => {
    stub({ patch: async () => new Response(JSON.stringify({ error: "Only admins can reassign someone else's conversation." }), { status: 403 }) });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getByRole("button", { name: /Take over/ }));
    await settle();
    expect(toasts.error).toEqual(["Couldn't apply change — Only admins can reassign someone else's conversation."]);
  });
});

describe("C.A.R.E inbox: a bulk action with no answer", () => {
  it("says it may or may not have been applied to the selected conversations", async () => {
    const sent = stub({ bulk: async () => { throw new TypeError("Failed to fetch"); } });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getAllByLabelText("Select conversation for bulk action")[0]!);
    fireEvent.click(await screen.findByTitle(/^Close 1 conversation/));
    fireEvent.click(screen.getByRole("button", { name: /Confirm close 1/ }));
    await settle();
    expect(toasts.error).toEqual([BULK]);
    expect(sent).toEqual(["BULK"]);
  });
  it("a gateway page with no sentence says the same (sweep 2026-12-26)", async () => {
    stub({ bulk: async () => new Response("<html>502</html>", { status: 502 }) });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.click(screen.getAllByLabelText("Select conversation for bulk action")[0]!);
    fireEvent.click(await screen.findByTitle(/^Close 1 conversation/));
    fireEvent.click(screen.getByRole("button", { name: /Confirm close 1/ }));
    await settle();
    expect(toasts.error).toEqual([BULK]);
  });
});

describe("C.A.R.E inbox: Co-pilot with no answer", () => {
  it("says no reply came back and leaves the composer as it was", async () => {
    stub({ copilot: async () => { throw new TypeError("Failed to fetch"); } });
    render(<ConversationsApp initialId="a" />);
    await screen.findByText("Message from customer Alpha");
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "My own words" } });
    fireEvent.click(screen.getByRole("button", { name: /AI Co-pilot/ }));
    await settle();
    expect(toasts.error).toEqual(["The server did not answer, so no reply came back."]);
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("My own words");
  });
});
