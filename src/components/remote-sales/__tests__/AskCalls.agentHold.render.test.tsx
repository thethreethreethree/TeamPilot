// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { AskCalls, agentBusy, agentLostNone, agentLostRunning } from "../AskCalls";

/**
 * An on-demand agent run whose answer was lost (sweep 2026-12-25). Its answer is never saved, so nothing can be read
 * back: THAT agent's button is held until the route's minute plus the margin has passed since the press, then freed and
 * said. Other agents and the Ask box are not held, and what the rep typed stays.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const calls = [{ sessionId: "s1", label: "Call 1" }, { sessionId: "s2", label: "Call 2" }];
const AGENTS = [{ id: "a1", name: "Risks raised", instruction: "List every risk." }, { id: "a2", name: "Next steps", instruction: "List the next steps." }];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
function serve(post: () => Promise<Response>) {
  const st = { posts: [] as Array<Record<string, unknown>> };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts.push(JSON.parse(String(init.body)));
      return post();
    }
    if (String(u) === "/api/coach/remote/on-demand-agents") return json({ agents: AGENTS });
    if (String(u).startsWith("/api/coach/remote/ask?recent=1")) return json({ available: true, chats: [] });
    return json({}, 404);
  }));
  return st;
}
const btn = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const askBtn = () => btn(/^(Ask|Asking…)$/);
async function runAgent(name: string) {
  render(<AskCalls title="Ask about the deal" calls={calls} onDemand />);
  const b = (await screen.findByRole("button", { name })) as HTMLButtonElement;
  fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "What did they say about budget?" } });
  fireEvent.click(b);
}

describe("AskCalls: an agent run whose answer was lost", () => {
  it("no answer holds only that agent, with a status line; the other agent, the Ask box and the typed question are free", async () => {
    const st = serve(async () => { throw new TypeError("Failed to fetch"); });
    await runAgent("Risks raised");
    const line = await screen.findByText(agentLostRunning("Risks raised"));
    expect(line.closest("[role=status]")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(btn("Risks raised").disabled).toBe(true);
    expect(btn("Next steps").disabled).toBe(false);
    expect((screen.getByPlaceholderText(/budget/) as HTMLInputElement).value).toBe("What did they say about budget?");
    expect(askBtn().disabled).toBe(false);
    fireEvent.click(btn("Risks raised"));
    expect(st.posts).toEqual([{ run: "a1", sessionIds: ["s1", "s2"] }]);
  });
  it("a gateway's error with no sentence holds it the same way; a cut-off answer is freed at once (the run has ended)", async () => {
    serve(async () => json({}, 502));
    await runAgent("Risks raised");
    expect(await screen.findByText(agentLostRunning("Risks raised"))).toBeTruthy();
    expect(btn("Risks raised").disabled).toBe(true);
    cleanup();
    serve(async () => new Response("{\"answ", { status: 200 }));
    await runAgent("Next steps");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(agentLostNone("Next steps")));
    expect(btn("Next steps").disabled).toBe(false);
  });
  it("the route's busy answer holds that agent with its own sentence, and pays for nothing more", async () => {
    const st = serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await runAgent("Risks raised");
    const line = await screen.findByText(agentBusy("Risks raised"));
    expect(line.closest("[role=status]")).toBeTruthy();
    expect(btn("Risks raised").disabled).toBe(true);
    expect(btn("Next steps").disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(st.posts).toHaveLength(1);
  });
  it("once the route's minute plus the margin has passed, the agent is freed and said, and not before", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const st = serve(async () => { throw new TypeError("Failed to fetch"); });
    await runAgent("Risks raised");
    expect(await screen.findByText(agentLostRunning("Risks raised"))).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(btn("Risks raised").disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(agentLostNone("Risks raised")));
    expect(btn("Risks raised").disabled).toBe(false);
    expect(screen.queryByText(agentLostRunning("Risks raised"))).toBeNull();
    expect(st.posts).toHaveLength(1);
  });
  it("a busy answer is freed the same way once its window has passed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await runAgent("Risks raised");
    expect(await screen.findByText(agentBusy("Risks raised"))).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(76_000); });
    await waitFor(() => expect(btn("Risks raised").disabled).toBe(false));
  });
  it("a refusal with a sentence is a plain failure: said, and the agent is free", async () => {
    serve(async () => json({ error: "That agent isn't available (it may have been retired)." }, 404));
    await runAgent("Risks raised");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("That agent isn't available (it may have been retired)."));
    expect(btn("Risks raised").disabled).toBe(false);
  });
  it("a double press while the first run is still going sends one run", async () => {
    let resolve: (r: Response) => void = () => {};
    const st = serve(() => new Promise<Response>((r) => { resolve = r; }));
    render(<AskCalls title="Ask about the deal" calls={calls} onDemand />);
    const b = (await screen.findByRole("button", { name: "Risks raised" })) as HTMLButtonElement;
    fireEvent.click(b);
    fireEvent.click(b);
    await act(async () => { resolve(json({ answer: "Price [1].", citations: [] })); });
    expect(await screen.findByText(/Risks raised · not saved/)).toBeTruthy();
    expect(st.posts).toHaveLength(1);
  });
});
