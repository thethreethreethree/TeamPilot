// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Agents, 0507 (C-AI-24). Pinned: an on-demand agent's "Run it by itself…" opens the agent editor with that
 * agent as its action and a call-added trigger; Save sends exactly that; the list says the action in words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const OD = "22222222-2222-4222-8222-222222222222";
const stub = (agents: unknown[], posts: Array<Record<string, unknown>>, onDemandFails = false) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ id: "a1" }));
    }
    const u = String(url);
    if (u.includes("/deal-stages")) return new Response(JSON.stringify({ stages: [] }));
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
    if (u.includes("/on-demand-agents") && onDemandFails) return new Response("{}", { status: 500 });
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [{ id: OD, name: "Risks raised", instruction: "List every risk the customer raised.", reference: null }] }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents, runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));

describe("Engage → Agents, on-demand action", () => {
  it("Run it by itself… opens the editor with the on-demand agent and saves it on a call-added trigger", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub([], posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: "Run it by itself…" }));
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).value).toBe("Risks raised (automatic)");
    await waitFor(() => expect((screen.getByLabelText("On-demand agent to run") as HTMLSelectElement).value).toBe(OD));
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toEqual({ name: "Risks raised (automatic)", trigger: { kind: "call_linked" }, actions: [{ kind: "on_demand", agent_id: OD }] }));
  });
  it("the list says the action in words", async () => {
    stub([{ id: "a1", name: "Risks", trigger: { kind: "call_linked" }, actions: [{ kind: "on_demand", agent_id: OD }], enabled: true }], []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/run an on-demand agent and keep its answer as a deal note/)).toBeTruthy();
  });
  it("a failed on-demand list is said in the editor, not hidden as if there were none", async () => {
    stub([], [], true);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    expect(await screen.findByText(/Couldn't load your on-demand agents, so running one isn't offered/)).toBeTruthy();
    expect(screen.queryByLabelText("On-demand agent to run")).toBeNull();
  });
});
