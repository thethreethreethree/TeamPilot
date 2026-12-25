// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Engage, 2026-12-24 sweep: each failure line used to say "Refresh to try again". Pinned: each one has a Try again
 * that reads that one thing again, and a read that then works replaces the line.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const FLOW_ROW = { key: "f1", name: "After the call", people: 1, stepsDone: 0, emails: 0, calls: 0, connectRate: null, meetings: 0, replies: 0, optOuts: 0 };
const step = [{ kind: "task", delay: { amount: 0, unit: "hours" }, title: "Do it" }];
/** Routes in `failing` answer 500; take one out and the next read works. Counts reads per route. */
function stub(failing: Set<string>) {
  const reads: Record<string, number> = {};
  const hit = (k: string) => { reads[k] = (reads[k] ?? 0) + 1; return failing.has(k); };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    const bad = () => new Response("{}", { status: 500 });
    if (u.includes("/api/team")) return hit("team") ? bad() : new Response(JSON.stringify({ members: [{ id: "me", full_name: "Me" }, { id: "bo", full_name: "Bo" }] }));
    if (u.includes("/stats/steps")) return hit("steps") ? bad() : new Response(JSON.stringify({ flow: { name: "After the call" }, steps: [] }));
    if (u.includes("/engage/stats")) return hit("stats") ? bad() : new Response(JSON.stringify({ byFlow: [FLOW_ROW], byRep: [], viewerId: "me" }));
    if (u.includes("/on-demand-agents")) return hit("onDemand") ? bad() : new Response(JSON.stringify({ agents: [{ id: "od1", name: "Risks raised", instruction: "List every risk the customer raised.", reference: null }] }));
    if (u.includes("/engage/flows")) return new Response(JSON.stringify({ flows: [{ id: "f-mine", name: "My flow", isCompany: false, steps: step, mine: true, ownerId: "me", sharedWith: [] }] }));
    if (u.includes("/deal-stages")) return new Response(JSON.stringify({ stages: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents: [], runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));
  return reads;
}
const tryAgainOn = async (text: RegExp) => {
  const line = (await screen.findByText(text)).closest('[role="alert"]') as HTMLElement;
  fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
};

describe("Engage failure lines offer Try again (2026-12-24 sweep)", () => {
  it("Analytics: a failed read is read again", async () => {
    const failing = new Set(["stats"]);
    stub(failing);
    render(<RemoteEngage />);
    fireEvent.click(screen.getByRole("tab", { name: /analytics/i }));
    expect((await screen.findByText(/Couldn.t load Engage analytics/)).textContent).not.toContain("Refresh");
    failing.delete("stats");
    await tryAgainOn(/Couldn.t load Engage analytics/);
    expect(await screen.findByRole("button", { name: /After the call/ })).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load Engage analytics/)).toBeNull();
  });
  it("a flow's steps: a failed read is read again", async () => {
    const failing = new Set(["steps"]);
    const reads = stub(failing);
    render(<RemoteEngage />);
    fireEvent.click(screen.getByRole("tab", { name: /analytics/i }));
    fireEvent.click(await screen.findByRole("button", { name: /After the call/ }));
    await screen.findByText(/Couldn.t load this flow.s steps/);
    failing.delete("steps");
    await tryAgainOn(/Couldn.t load this flow.s steps/);
    await waitFor(() => expect(screen.queryByText(/Couldn.t load this flow.s steps/)).toBeNull());
    expect(reads.steps).toBe(2);
  });
  it("Flows → Share: a failed team read is read again", async () => {
    const failing = new Set(["team"]);
    stub(failing);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Flows" }));
    fireEvent.click(await screen.findByRole("button", { name: "Share…" }));
    failing.delete("team");
    await tryAgainOn(/Couldn.t load your team/);
    expect(await within(screen.getByRole("group")).findByLabelText("Bo")).toBeTruthy();
  });
  it("Agents: the on-demand list and the editor's on-demand picker each read again", async () => {
    const failing = new Set(["onDemand"]);
    const reads = stub(failing);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    await screen.findByText(/Couldn.t load on-demand agents\./);
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    await screen.findByText(/Couldn.t load your on-demand agents, so running one isn.t offered\./);
    failing.delete("onDemand");
    const before = reads.onDemand ?? 0;
    await tryAgainOn(/Couldn.t load your on-demand agents, so running one isn.t offered/);
    await waitFor(() => expect(screen.queryByText(/so running one isn.t offered/)).toBeNull());
    expect(reads.onDemand).toBe(before + 1);
    await tryAgainOn(/Couldn.t load on-demand agents\./);
    await waitFor(() => expect(screen.queryByText(/Couldn.t load on-demand agents\./)).toBeNull());
    expect(screen.getByRole("button", { name: "Run it by itself…" })).toBeTruthy();
  });
  it("the agent editor: a failed team read is read again", async () => {
    const failing = new Set(["team"]);
    stub(failing);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    failing.delete("team");
    await tryAgainOn(/Couldn.t load your team/);
    expect(await screen.findByLabelText("Bo")).toBeTruthy();
  });
});
