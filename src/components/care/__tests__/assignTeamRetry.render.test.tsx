// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * 2026-12-24 sweep: when the team could not be read, the conversation header and the bulk bar said assigning was
 * unavailable and to reload the page. Both now have Try again, which reads the team once more.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("../ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { ConversationsApp, BulkActionBar } from "../ConversationsApp";

const convo = { id: "a", companyId: "c1", status: "open", priority: "normal", subject: "Order for Alpha", assignedAgentId: null, aiResponding: false,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z" };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;

describe("Care inbox: the team notice offers Try again", () => {
  it("in the conversation header, Try again reads the team and Assign appears", async () => {
    let teamDown = true;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
      if (url === "/api/care/agent/team") return teamDown ? new Response("{}", { status: 500 }) : ok({ agents: [{ id: "u2", fullName: "Ana", role: "agent", isSupportAgent: true }] });
      if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo] });
      if (url === "/api/care/agent/conversations/a") return ok({ messages: [] });
      if (url.endsWith("/events")) return ok({ events: [] });
      return ok({});
    }));
    render(<ConversationsApp initialId="a" />);
    const line = await lineOf(/Couldn.t load your team, so assigning is unavailable/);
    expect(line.textContent).not.toMatch(/Reload/);
    teamDown = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(screen.queryByText(/Couldn.t load your team/)).toBeNull());
    expect(screen.getAllByRole("button", { name: /Assign/ }).length).toBeGreaterThan(0);
  });

  it("in the bulk bar, Try again asks for the team", () => {
    const retry = vi.fn(async () => {});
    render(
      <BulkActionBar count={2} team={[]} teamFailed currentUserId="u1" viewKey={"mine" as never} acting={false}
        onClear={() => {}} onArchive={() => {}} onReopen={() => {}} onAssign={() => {}} onRetryTeam={retry} />,
    );
    const line = screen.getByText(/Couldn.t load your team/).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
