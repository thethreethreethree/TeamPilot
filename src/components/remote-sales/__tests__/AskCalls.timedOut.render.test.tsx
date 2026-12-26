// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { AskCalls, ASK_LOST_NONE, ASK_LOST_STOPPED, agentLostNone, agentLostStopped } from "../AskCalls";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

/**
 * Review round 48. A 504 means the platform stopped the run at its maxDuration, before the route let go of its run claim,
 * so a press before the claim goes stale is refused as busy. Ask (for that question) and the agent's button stay held over
 * that window with the line that says the run stopped, and are freed only once the server has let go of it.
 */
const ASK_MAX_S = 120;
const AGENT_MAX_S = 60;
const calls = [{ sessionId: "s1", label: "Call 1" }, { sessionId: "s2", label: "Call 2" }];
const AGENTS = [{ id: "a1", name: "Risks raised", instruction: "List every risk." }];
const Q = "What does Dana care about most?";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
let posts = 0;
beforeEach(() => {
  posts = 0;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-26T10:00:00Z"));
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts += 1;
      return new Response("<html>Gateway timeout</html>", { status: 504 });
    }
    if (String(u) === "/api/coach/remote/on-demand-agents") return json({ agents: AGENTS });
    if (String(u).startsWith("/api/coach/remote/ask?recent=1")) return json({ available: true, chats: [] });
    return json({}, 404);
  }));
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const btn = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const askBtn = () => btn(/^(Ask|Asking…)$/);
let pressedAt = 0;
const advanceTo = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(Math.max(0, pressedAt + ms - Date.now()));
  });
};
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(20); });

describe("AskCalls: a run the platform stopped (504)", () => {
  it("Ask stays held for that question with the stopped line, and a Check again frees it only after the claim's window", async () => {
    render(<AskCalls title="Ask about Dana" calls={calls} />);
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: Q } });
    pressedAt = Date.now();
    fireEvent.click(askBtn());
    const line = (await screen.findByText(ASK_LOST_STOPPED, { exact: false })).closest('[role="status"]') as HTMLElement;
    expect(line).toBeTruthy();
    await advanceTo(ASK_MAX_S * 1000 + LOST_MARGIN_MS + 5_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await flush();
    await waitFor(() => expect(screen.getByText(/Nothing new yet\./)).toBeTruthy());
    expect(screen.getByText(ASK_LOST_STOPPED, { exact: false })).toBeTruthy();
    expect(askBtn().disabled).toBe(true);
    await advanceTo(claimStaleMs(ASK_MAX_S) + LOST_MARGIN_MS + 1_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(ASK_LOST_NONE));
    expect(askBtn().disabled).toBe(false);
    expect(posts).toBe(1);
  });

  it("the agent's button stays held with the stopped line past its minute plus the margin, and is freed only after the claim's window", async () => {
    render(<AskCalls title="Ask about the deal" calls={calls} onDemand />);
    const agent = (await screen.findByRole("button", { name: "Risks raised" })) as HTMLButtonElement;
    pressedAt = Date.now();
    fireEvent.click(agent);
    expect((await screen.findByText(agentLostStopped("Risks raised"), { exact: false })).closest('[role="status"]')).toBeTruthy();
    await advanceTo(AGENT_MAX_S * 1000 + LOST_MARGIN_MS + 5_000);
    expect(screen.getByText(agentLostStopped("Risks raised"), { exact: false }).closest('[role="status"]')).toBeTruthy();
    expect(btn("Risks raised").disabled).toBe(true);
    await advanceTo(claimStaleMs(AGENT_MAX_S) + LOST_MARGIN_MS - 1_000);
    expect(btn("Risks raised").disabled).toBe(true);
    await advanceTo(claimStaleMs(AGENT_MAX_S) + LOST_MARGIN_MS + 1_000);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(agentLostNone("Risks raised")));
    expect(btn("Risks raised").disabled).toBe(false);
    expect(posts).toBe(1);
  });

  // Review round 49: a stopped run is kept in this tab, so a reload inside its window pays for nothing more.
  it("after a reload, the agent's button is held again with the line that says when it comes back", async () => {
    render(<AskCalls title="Ask about the deal" calls={calls} onDemand />);
    fireEvent.click(await screen.findByRole("button", { name: "Risks raised" }));
    await screen.findByText(agentLostStopped("Risks raised"), { exact: false });
    cleanup();
    render(<AskCalls title="Ask about the deal" calls={calls} onDemand />);
    const line = (await screen.findByText(agentLostStopped("Risks raised"), { exact: false })).closest('[role="status"]') as HTMLElement;
    expect(line.textContent).toContain("It comes back");
    expect(btn("Risks raised").disabled).toBe(true);
    cleanup();
    // Other calls are another run: not held.
    render(<AskCalls title="Ask about the deal" calls={[{ sessionId: "s3", label: "Call 3" }]} onDemand />);
    expect(((await screen.findByRole("button", { name: "Risks raised" })) as HTMLButtonElement).disabled).toBe(false);
    expect(posts).toBe(1);
  });

  it("after a reload, asking the stopped question again reads instead of paying, and says when it comes back", async () => {
    const ask = async () => {
      render(<AskCalls title="Ask about Dana" calls={calls} />);
      fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: Q } });
      fireEvent.click(askBtn());
      return (await screen.findByText(ASK_LOST_STOPPED, { exact: false })).closest('[role="status"]') as HTMLElement;
    };
    await ask();
    cleanup();
    const line = await ask();
    expect(line.textContent).toContain("It comes back");
    expect(askBtn().disabled).toBe(true);
    expect(posts).toBe(1);
  });
});
