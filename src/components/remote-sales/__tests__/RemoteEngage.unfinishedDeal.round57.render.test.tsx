// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * Review round 57: a run that named its deal links to it and says where to look. Before (review round 55): a run that took its claim and saved no result is one plain line on its agent's card, saying only what
 * the record shows (it started; no result was saved). Pinned: the line, on the right card only; at most five, the rest
 * counted; they never take a place among the five newest runs; a failed read is said once, as an alert, never as none.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage, UNFINISHED_LOOK } from "../RemoteEngage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const agent = (id: string, name: string) => ({ id, name, owner_id: "me", trigger: { kind: "deal_created" }, actions: [{ kind: "todo", title: "Call" }], enabled: true });
const at = (h: number) => new Date(Date.UTC(2026, 11, 20, h)).toISOString();
const stub = (data: Record<string, unknown>) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    if (u.includes("/agents/policy")) return new Response(JSON.stringify({ policy: null, canManage: true }));
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify(data));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [{ id: "d1", name: "Acme" }] }));
    if (u.includes("/deal-stages")) return new Response(JSON.stringify({ stages: [] }));
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));
const open = async () => {
  render(<RemoteEngage />);
  fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
};
const card = async (name: string) => (await screen.findByText(name)).closest("li") as HTMLElement;

const DEAL = "11111111-1111-4111-8111-111111111111";
describe("Engage → Agents, an unfinished run that named its deal", () => {
  it("links to the deal and says to check its to-dos and notes", async () => {
    stub({ agents: [agent("a1", "Opener")], runs: [], decisions: [], viewerId: "me", unfinished: [{ agent_id: "a1", created_at: at(9), deal_id: DEAL }] });
    await open();
    const c = await card("Opener");
    const link = within(c).getByRole("link", { name: "Open the deal" });
    expect(link.getAttribute("href")).toBe(`/dashboard/remote-sales/pipeline?p=${DEAL}`);
    expect(c.textContent).toContain(UNFINISHED_LOOK);
  });
  it("a run with no deal named shows no link", async () => {
    stub({ agents: [agent("a1", "Opener")], runs: [], decisions: [], viewerId: "me", unfinished: [{ agent_id: "a1", created_at: at(9) }] });
    await open();
    const c = await card("Opener");
    expect(within(c).queryByRole("link", { name: "Open the deal" })).toBeNull();
    expect(c.textContent).not.toContain(UNFINISHED_LOOK);
  });
});
