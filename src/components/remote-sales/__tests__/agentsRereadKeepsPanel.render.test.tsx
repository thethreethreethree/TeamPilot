// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 28 (RS8): the Engage Agents list keeps what it showed when the read after an action fails, under a
 * notice, rather than replacing the panel with "Couldn't load agents." Nothing pinned that branch; this does.
 */
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));
const down = () => Promise.reject(new TypeError("Failed to fetch"));
const AGENT = { id: "ag1", name: "Brief writer", enabled: true, needs_approval: false, trigger: { kind: "stage", stage: "proposal" }, actions: [], owner_id: "me" };

describe("Engage Agents: a failed read after an action", () => {
  it("keeps the agents listed and says the last refresh did not finish", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (u.includes("/on-demand-agents")) return ok({ agents: [] });
      if (u.includes("/remote/agents") && init?.method === "POST") return ok({ ok: true });
      if (u.includes("/remote/agents")) {
        reads += 1;
        return reads === 1 ? ok({ agents: [AGENT], runs: [] }) : down();
      }
      if (u.includes("/api/team")) return ok({ members: [] });
      if (u.includes("/trackers")) return ok({ trackers: [] });
      if (u.includes("/prospects")) return ok({ prospects: [] });
      return ok({ items: [], outcomes: [], viewerId: "me" });
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText("Brief writer")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(reads).toBe(2));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.getByText("Brief writer")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load agents/)).toBeNull();
  });
});
