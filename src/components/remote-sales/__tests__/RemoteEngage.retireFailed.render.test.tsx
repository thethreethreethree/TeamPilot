// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/** Engage → Flows → Retire (review 2026-12-15): a refused retire used to do nothing at all; it now says so on the flow. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const step = [{ kind: "task", delay: { amount: 0, unit: "hours" }, title: "Do it" }];

describe("Engage → Flows → Retire", () => {
  it("a refused retire says why on that flow", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") return new Response(JSON.stringify({ error: "That flow still has people in it." }), { status: 409 });
      if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
      if (u.includes("/engage/flows")) return new Response(JSON.stringify({ flows: [{ id: "f1", name: "My flow", isCompany: false, steps: step, mine: true, ownerId: "me", sharedWith: [] }] }));
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Flows" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retire" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That flow still has people in it.");
  });
});

describe("Engage → Flows: a refresh after retire that fails keeps the flows (2026-12-24)", () => {
  it("the list stays under a notice, and Try again reads it again", async () => {
    let flowReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
      if (u.includes("/engage/flows")) {
        flowReads += 1;
        if (flowReads === 2) throw new TypeError("Failed to fetch");
        const flows = [{ id: "f1", name: "My flow", isCompany: false, steps: step, mine: true, ownerId: "me", sharedWith: [] }];
        return new Response(JSON.stringify({ flows: flowReads === 1 ? flows : [] }));
      }
      if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
      if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
      if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
      return new Response(JSON.stringify({ items: [], outcomes: [], viewerId: "me" }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Flows" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retire" }));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.getByText("My flow")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load flows/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(screen.queryByText("My flow")).toBeNull());
    expect(flowReads).toBe(3);
  });
});
