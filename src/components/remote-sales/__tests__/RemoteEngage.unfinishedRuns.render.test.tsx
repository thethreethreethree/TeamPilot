// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/**
 * Review round 55: a run that took its claim and saved no result is one plain line on its agent's card, saying only what
 * the record shows (it started; no result was saved). Pinned: the line, on the right card only; at most five, the rest
 * counted; they never take a place among the five newest runs; a failed read is said once, as an alert, never as none.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage, unfinishedRunLine } from "../RemoteEngage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const agent = (id: string, name: string) => ({ id, name, owner_id: "me", trigger: { kind: "deal_created" }, actions: [{ kind: "todo", title: "Call" }], enabled: true });
const run = (id: number, agentId = "a1") => ({ id, agent_id: agentId, prospect_id: "d1", test: false, ok: true, skipped: null, results: [{ kind: "todo", ok: true, detail: `Ran ${id}.` }], created_at: "2026-12-14T10:00:00Z" });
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

describe("Engage → Agents, runs that started and saved no result", () => {
  it("shows one plain line on its own agent's card, and none on another's", async () => {
    stub({ agents: [agent("a1", "Opener"), agent("a2", "Closer")], runs: [run(5)], decisions: [], viewerId: "me", unfinished: [{ agent_id: "a2", created_at: at(9) }] });
    await open();
    const closer = await card("Closer");
    expect(within(closer).getByText(unfinishedRunLine(at(9)))).toBeTruthy();
    expect(unfinishedRunLine(at(9))).toMatch(/Started, and its result was never saved, so what it did, if anything, isn't shown here\.$/);
    expect(within(await card("Opener")).queryByText(/never saved/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("they don't push runs off the card: the five newest runs still show beside them", async () => {
    stub({ agents: [agent("a1", "Opener")], runs: [run(9), run(8), run(7), run(6), run(5), run(4)], decisions: [], viewerId: "me", unfinished: [{ agent_id: "a1", created_at: at(9) }, { agent_id: "a1", created_at: at(8) }] });
    await open();
    const c = await card("Opener");
    for (const n of [9, 8, 7, 6, 5]) expect(within(c).getByText(new RegExp(`Ran ${n}\\.`))).toBeTruthy();
    expect(within(c).queryByText(/Ran 4\./)).toBeNull();
    expect(within(c).getAllByText(/never saved/)).toHaveLength(2);
  });
  it("shows at most five, newest first, and counts the rest", async () => {
    const unfinished = [12, 11, 10, 9, 8, 7, 6].map((h) => ({ agent_id: "a1", created_at: at(h) }));
    stub({ agents: [agent("a1", "Opener")], runs: [], decisions: [], viewerId: "me", unfinished });
    await open();
    const c = await card("Opener");
    const lines = within(c).getAllByText(/Started, and its result was never saved/);
    expect(lines.map((l) => l.textContent)).toEqual([12, 11, 10, 9, 8].map((h) => unfinishedRunLine(at(h))));
    expect(within(c).getByText("2 more runs started earlier and never saved a result.")).toBeTruthy();
  });
  it("exactly five are all shown, with nothing counted", async () => {
    const unfinished = [12, 11, 10, 9, 8].map((h) => ({ agent_id: "a1", created_at: at(h) }));
    stub({ agents: [agent("a1", "Opener")], runs: [], decisions: [], viewerId: "me", unfinished });
    await open();
    const c = await card("Opener");
    expect(within(c).getAllByText(/Started, and its result was never saved/)).toHaveLength(5);
    expect(within(c).queryByText(/more run/)).toBeNull();
  });
  it("one more is counted in the singular", async () => {
    const unfinished = [12, 11, 10, 9, 8, 7].map((h) => ({ agent_id: "a1", created_at: at(h) }));
    stub({ agents: [agent("a1", "Opener")], runs: [], decisions: [], viewerId: "me", unfinished });
    await open();
    expect(within(await card("Opener")).getByText("1 more run started earlier and never saved a result.")).toBeTruthy();
  });
  it("a failed read is said once, as an alert, and no card claims there are none", async () => {
    stub({ agents: [agent("a1", "Opener"), agent("a2", "Closer")], runs: [run(5)], decisions: [], viewerId: "me", unfinished: null });
    await open();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't check for agent runs that started and never saved a result, so any there are aren't listed below.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText(/Started, and its result/)).toBeNull();
  });
  it("an answer without the list (a server from before it) says nothing, not that the read failed", async () => {
    stub({ agents: [agent("a1", "Opener")], runs: [run(5)], decisions: [], viewerId: "me" });
    await open();
    await card("Opener");
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("a failed read with no agents listed says nothing about runs", async () => {
    stub({ agents: [], runs: [], decisions: [], viewerId: "me", unfinished: null });
    await open();
    await screen.findByText(/No agents yet/);
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("an empty list says nothing", async () => {
    stub({ agents: [agent("a1", "Opener")], runs: [run(5)], decisions: [], viewerId: "me", unfinished: [] });
    await open();
    await card("Opener");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/never saved/)).toBeNull();
  });
});
