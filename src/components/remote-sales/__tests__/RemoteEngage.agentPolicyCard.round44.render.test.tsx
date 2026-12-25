// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Review round 44: each agent card says how the company agent policy limits that agent (it waits for its owner's
 * approval, or some of its steps are skipped), from agentPolicyVerdict and the policy the Agents tab already reads. A
 * policy that could not be read is said once for the list, and no card guesses.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage } from "../RemoteEngage";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENTS = [
  { id: "a1", name: "Skips webhook", trigger: { kind: "deal_created" }, actions: [{ kind: "notify", to: "rep" }, { kind: "webhook" }], enabled: true },
  { id: "a2", name: "Waits on to-do", trigger: { kind: "deal_created" }, actions: [{ kind: "todo", title: "Call them", due_days: 1 }], enabled: true },
  { id: "a3", name: "Nothing left", trigger: { kind: "deal_created" }, actions: [{ kind: "webhook" }], enabled: true },
  { id: "a4", name: "Untouched", trigger: { kind: "deal_created" }, actions: [{ kind: "brief" }], enabled: true },
];

function serve(policy: { status: number; body: unknown }) {
  const st = { policyReads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/agents/policy")) {
      st.policyReads += 1;
      if (init?.method === "PUT") return new Response(JSON.stringify({ policy: { ...JSON.parse(String(init.body)), setAt: "2026-12-26T10:00:00Z", setBy: "adm" } }));
      return new Response(JSON.stringify(policy.body), { status: policy.status });
    }
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) return new Response(JSON.stringify({ agents: AGENTS, runs: [] }));
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));
  return st;
}
const card = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

describe("Engage → Agents: what the company policy does to each agent", () => {
  it("each card names the skipped steps or the wait, from the verdict; an agent it doesn't touch says nothing", async () => {
    const st = serve({ status: 200, body: { policy: { blocked: ["webhook"], approval: ["todo"], setAt: "2026-12-24T09:00:00Z", setBy: "adm" }, canManage: true } });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    await screen.findByText("The company's agent policy skips its step to send webhooks to other systems.");
    expect(card("Skips webhook").textContent).toContain("The company's agent policy skips its step to send webhooks to other systems.");
    expect(card("Waits on to-do").textContent).toContain("The company's agent policy makes it wait for its owner's approval before it acts, because it would add to-dos.");
    expect(card("Nothing left").textContent).toContain("The company's agent policy doesn't let agents send webhooks to other systems, so this agent does nothing when it runs.");
    expect(card("Untouched").textContent).not.toMatch(/company's agent policy/);
    expect(screen.queryByText(/couldn't be read, so the agents below/)).toBeNull();
    // One read of the policy for the panel and the cards together.
    expect(st.policyReads).toBe(1);
  });

  it("a policy that couldn't be read is said once, and no card guesses", async () => {
    serve({ status: 500, body: { error: "Couldn't load your company's agent policy." } });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    expect(await screen.findAllByText("Your company's agent policy couldn't be read, so the agents below don't say whether it limits them.")).toHaveLength(1);
    await screen.findByText(/Couldn't load your company's agent policy/);
    for (const a of AGENTS) expect(card(a.name).textContent).not.toMatch(/company's agent policy/);
  });

  it("no company policy: no card mentions it", async () => {
    serve({ status: 200, body: { policy: null, canManage: true } });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    await screen.findByText(/No limits are set yet/);
    await act(async () => {});
    for (const a of AGENTS) expect(card(a.name).textContent).not.toMatch(/company's agent policy/);
  });

  it("a saved policy changes the cards at once", async () => {
    serve({ status: 200, body: { policy: null, canManage: true } });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    await screen.findByText(/No limits are set yet/);
    fireEvent.change(screen.getByLabelText("Agents may write the deal brief"), { target: { value: "approval" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save the policy" })); });
    await screen.findByText("Saved. Agents follow it from their next run.");
    expect(card("Untouched").textContent).toContain("makes it wait for its owner's approval before it acts, because it would write the deal brief.");
  });
});
