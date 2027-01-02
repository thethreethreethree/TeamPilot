// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Agents, C-AI-60 (2027-01-02): "A deal turns at risk" is a trigger. The editor says what runs it (the board's
 * verdict, nightly, once each time it turns, not on deals already at risk), shows no stage fields, saves just its kind;
 * a saved one is described in words; the ready-made agent opens the editor on its choice.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const AGENT = { id: "a1", name: "Gate", owner_id: "me", trigger: { kind: "call_linked" }, actions: [{ kind: "todo", title: "Send pricing" }], enabled: true, needs_approval: true };
const stub = (data: Record<string, unknown>, posts: Array<Record<string, unknown>>) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true, skipped: null, results: [{ detail: "Added the to-do." }] }));
    }
    const u = String(url);
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify(data));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [{ id: "d1", name: "Acme" }] }));
    if (u.includes("/deal-stages")) return new Response(JSON.stringify({ stages: [] }));
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));

describe("Engage → Agents, a deal turns at risk", () => {
  it("says what runs it and saves just its kind", async () => {
    const posts: Array<Record<string, unknown>> = [];
    stub({ agents: [], runs: [], decisions: [], viewerId: "me" }, posts);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "At risk" } });
    fireEvent.click(screen.getByRole("button", { name: "A deal turns at risk" }));
    expect(screen.getByText(/When an open deal turns at risk — the board's verdict, two or more of its warnings under your company's Warning limits, not counting a missing amount or to-do/)).toBeTruthy();
    expect(screen.getByText(/deals already at risk when you switch it on are left alone/)).toBeTruthy();
    expect(screen.queryByLabelText("Stage")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ name: "At risk", trigger: { kind: "deal_at_risk" } }));
    expect((posts.at(-1) as { trigger: Record<string, unknown> }).trigger).toEqual({ kind: "deal_at_risk" });
  });
  it("a saved one is described in words, and the ready-made agent opens the editor on its choice", async () => {
    stub({ agents: [{ ...AGENT, needs_approval: false, trigger: { kind: "deal_at_risk" } }], runs: [], decisions: [], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/When an open deal turns at risk on the board — two or more of its warnings, not counting a missing amount or to-do \(checked when the deal is edited, when a call on it is analyzed, and each night, once each time it turns\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deal turned at risk" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "A deal turns at risk" }).getAttribute("aria-pressed")).toBe("true"));
  });
  it("a trigger this page doesn't know yet says so and asks for a reload, not 'When a deal :' (supervisor round 65)", async () => {
    stub({ agents: [{ ...AGENT, needs_approval: false, trigger: { kind: "some_future_kind" } }], runs: [], decisions: [], viewerId: "me" }, []);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findByText(/This agent starts on something this page doesn't know yet\. Reload the page to see it\./)).toBeTruthy();
    expect(screen.queryByText(/When a deal :/)).toBeNull();
  });
});
