// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Saving a flow or an agent creates one. With no answer (a dropped connection, a gateway page) it may have been saved,
 * so the editor keeps what was built, says to check the list below, and that list is read again; a refusal in the
 * route's words stays a refusal and reads nothing.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
import { RemoteEngage, FLOW_NO_ANSWER, AGENT_NO_ANSWER } from "../RemoteEngage";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

type Answer = "throw" | { status: number; body: unknown };
function serve(save: Answer) {
  const reads = { flows: 0, agents: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      if (save === "throw") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(save.body), { status: save.status });
    }
    if (u.includes("/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
    if (u.includes("/agents")) { reads.agents++; return new Response(JSON.stringify({ agents: [], runs: [] })); }
    if (u.includes("/trackers")) return new Response(JSON.stringify({ trackers: [] }));
    if (u.includes("/prospects")) return new Response(JSON.stringify({ prospects: [] }));
    if (u.includes("/api/team")) return new Response(JSON.stringify({ members: [] }));
    if (u.includes("/flows")) { reads.flows++; return new Response(JSON.stringify({ flows: [] })); }
    return new Response(JSON.stringify({ items: [], outcomes: [], flows: [], viewerId: "me" }));
  }));
  return reads;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function saveFlow() {
  render(<RemoteEngage />);
  fireEvent.click(await screen.findByText("Flows"));
  fireEvent.click(await screen.findByText("New flow"));
  fireEvent.change(screen.getByLabelText("Flow name"), { target: { value: "After the demo" } });
  fireEvent.click(screen.getByRole("button", { name: "Save flow" }));
}
async function saveAgent() {
  render(<RemoteEngage />);
  fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
  fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
  fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Close soon" } });
  fireEvent.click(screen.getByRole("button", { name: "A close date is near" }));
  fireEvent.change(screen.getByLabelText("Days before the close date"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
}

describe("Engage — a save with no answer", () => {
  it.each<[string, Answer]>([["a dropped connection", "throw"], ["a gateway page", { status: 504, body: {} }]])("flow, %s: says it may be saved, keeps the editor, reads the flows again", async (_label, answer) => {
    const reads = serve(answer);
    await saveFlow();
    expect((await screen.findByRole("alert")).textContent).toBe(FLOW_NO_ANSWER);
    expect((screen.getByLabelText("Flow name") as HTMLInputElement).value).toBe("After the demo");
    await waitFor(() => expect(reads.flows).toBeGreaterThanOrEqual(2));
  });
  it("flow, a refusal: says the route's words and reads nothing again", async () => {
    const reads = serve({ status: 400, body: { error: "A flow needs a name." } });
    await saveFlow();
    expect((await screen.findByRole("alert")).textContent).toBe("A flow needs a name.");
    const before = reads.flows;
    await new Promise((r) => setTimeout(r, 30));
    expect(reads.flows).toBe(before);
  });
  it.each<[string, Answer]>([["a dropped connection", "throw"], ["a gateway page", { status: 502, body: {} }]])("agent, %s: says it may be saved, keeps the editor, reads the agents again", async (_label, answer) => {
    const reads = serve(answer);
    await saveAgent();
    expect(await screen.findByText(AGENT_NO_ANSWER)).toBeTruthy();
    expect((screen.getByLabelText("Agent name") as HTMLInputElement).value).toBe("Close soon");
    await waitFor(() => expect(reads.agents).toBeGreaterThanOrEqual(2));
  });
  it("agent, a refusal: says the route's words", async () => {
    serve({ status: 400, body: { error: "Pick at least one action." } });
    await saveAgent();
    expect(await screen.findByText("Pick at least one action.")).toBeTruthy();
    expect(screen.queryByText(AGENT_NO_ANSWER)).toBeNull();
  });
});
