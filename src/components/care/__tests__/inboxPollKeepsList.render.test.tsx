// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

/**
 * Audit 2026-12-15: the agent inbox reloads every 5 seconds. One failed reload replaced the conversation list with
 * "Couldn't load conversations." and nothing cleared it, so the inbox stayed empty until the agent reloaded the page.
 * Pinned: after a first load, a failed reload keeps the list and the next good reload carries on; a first load that
 * fails still says so, and a later good load clears that message.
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
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** inbox: "ok" | "500" | "down", switchable between polls. */
function stubInbox(state: { inbox: "ok" | "500" | "down" }) {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const url = String(u);
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) {
      if (state.inbox === "500") return new Response("{}", { status: 500 });
      if (state.inbox === "down") throw new TypeError("Failed to fetch");
      return ok({ conversations: [convo("a", "Order for Alpha")] });
    }
    return ok({});
  }));
}

async function nextPoll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5_000);
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Care inbox — the 5-second reload", () => {
  it("keeps the list when a reload gets a server error, then when it cannot reach the server", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = { inbox: "ok" as "ok" | "500" | "down" };
    stubInbox(state);
    render(<ConversationsApp />);
    expect((await screen.findAllByText("Order for Alpha")).length).toBeGreaterThan(0);
    state.inbox = "500";
    await nextPoll();
    expect(screen.queryAllByText("Order for Alpha").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Couldn.t load conversations/)).toBeNull();
    state.inbox = "down";
    await nextPoll();
    expect(screen.queryAllByText("Order for Alpha").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Couldn.t reach the server/)).toBeNull();
  });

  it("says so when the first load fails, and a later good load brings the list back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = { inbox: "500" as "ok" | "500" | "down" };
    stubInbox(state);
    render(<ConversationsApp />);
    expect(await screen.findByText(/Couldn.t load conversations/)).toBeTruthy();
    state.inbox = "ok";
    await nextPoll();
    expect((await screen.findAllByText("Order for Alpha")).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Couldn.t load conversations/)).toBeNull();
  });
});
