// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * What followed an agent's runs (C-PLAT-07): nothing is read until it is opened; the counts are said in words with the
 * line that they are what followed, not what the agent caused; a failed read is held behind Try again, which only reads
 * and says a second failure; a refusal is said in the route's words.
 */
import { AgentMeasure } from "../AgentMeasure";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const measure = {
  runs: { total: 4, acted: 2, skipped: 1, waiting: 1, tests: 1 },
  actions: { done: 3, notDone: 1, waiting: 1 },
  approvals: { approved: 1, declined: 2, undecided: 1 },
  todos: { added: 2, completed: 1, notDoing: 1, open: 0, notVisible: 0, untracked: 3 },
  steps: { briefs: 1, suggested: 3, added: 1, notDoing: 1, undecided: 1, briefsNotVisible: 0, briefsUntracked: 0 },
  deals: { actedOn: 2, won: 1, lost: 0, open: 0, notVisible: 1 },
};
function mount(fails = 0) {
  const st = { gets: 0, fails };
  vi.stubGlobal("fetch", vi.fn(async () => {
    st.gets += 1;
    if (st.fails > 0) { st.fails -= 1; return new Response(JSON.stringify({ error: "Couldn't count what followed this agent's runs." }), { status: 500 }); }
    return new Response(JSON.stringify({ days: 90, since: "2026-09-27", capped: false, runCap: 5000, measure }));
  }));
  render(<AgentMeasure agentId="a1" agentName="Proposal agent" />);
  return st;
}

describe("AgentMeasure", () => {
  it("reads nothing until opened, then says the counts as what followed", async () => {
    const st = mount();
    expect(st.gets).toBe(0);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /What followed its runs/ })); });
    await screen.findByText(/Deals it acted on:/);
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/4 runs since 2026-09-27 — acted on 2, skipped 1, waiting for approval 1 \(1 test not counted\)/);
    expect(text).toMatch(/approved 1, declined 2/);
    expect(text).toMatch(/completed 1, marked not doing 1, still open 0/);
    expect(text).toMatch(/3 earlier to-dos weren't linked to this agent/);
    expect(text).toMatch(/added as a to-do 1, not doing 1, no decision yet 1/);
    expect(text).toMatch(/now won 1, lost 0, open 0, not visible to you 1/);
    expect(text).toMatch(/not what the agent caused/);
    expect(text).not.toMatch(/success|effective|caused by|led to|because of|thanks to/i);
    expect(st.gets).toBe(1);
  });

  it("a failed read is held behind Try again, which only reads, and a second failure says so", async () => {
    const st = mount(2);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /What followed its runs/ })); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't count what followed this agent's runs/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await screen.findByText(/Deals it acted on:/);
    expect(st.gets).toBe(3);
  });
});
