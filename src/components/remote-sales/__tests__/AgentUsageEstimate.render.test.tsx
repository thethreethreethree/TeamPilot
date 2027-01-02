// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * What an agent would use (C-COM-05): no AI steps → said without a read; per run and per month in calls and tokens,
 * never money; too few calls to measure → said; no same-trigger agent → no month; a failed read held behind Try again
 * that only reads and says a second failure; numbers for older picks never shown for new ones.
 */
import { AgentUsageEstimate } from "../AgentUsageEstimate";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const rules = { days: 90, minEngineCalls: 5, matchCap: 20 };
const resp = (o: Record<string, unknown> = {}) => ({
  estimate: { days: 90, steps: [{ kind: "brief", samples: 10, inputPerCall: 3000, outputPerCall: 600 }], perRun: { calls: 1, tokens: 3600 }, runs: 45, runsPerMonth: 15, perMonth: { calls: 15, tokens: 54000 }, ...o },
  sameTriggerAgents: 1, capped: false, rules,
});
function stub(answers: Array<{ status?: number; body?: unknown; wait?: Promise<void> }>) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    urls.push(u);
    const a = answers.shift() ?? { body: resp() };
    if (a.wait) await a.wait;
    return new Response(JSON.stringify(a.body ?? { error: "x" }), { status: a.status ?? 200 });
  }));
  return urls;
}
const settle = async () => { await act(async () => { vi.advanceTimersByTime(500); }); await act(async () => {}); };

describe("AgentUsageEstimate", () => {
  it("steps with no AI are said to use none, with no read", async () => {
    vi.useFakeTimers();
    const urls = stub([]);
    render(<AgentUsageEstimate trigger={{ kind: "deal_created" }} actions={["notify", "todo"]} />);
    await settle();
    expect(urls).toEqual([]);
    expect(document.body.textContent).toMatch(/These actions use no AI, so a run of this agent makes no AI calls\./);
  });

  it("says per run and per month in calls and tokens, from the company's own use, and never a price", async () => {
    vi.useFakeTimers();
    const urls = stub([{ body: resp() }]);
    render(<AgentUsageEstimate trigger={{ kind: "deal_created" }} actions={["brief", "notify"]} />);
    await settle();
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/Deal brief: at most 1 AI call a run, about 3,000 tokens in and 600 out \(the average of your company's 10 deal brief calls in the last 90 days\)\./);
    expect(text).toMatch(/Each run: at most 1 AI call, about 3,600 tokens\./);
    expect(text).toMatch(/The busiest agent with this same trigger ran 45 times in the last 90 days \(about 15 a month\)\. At that rate: at most 15 AI calls a month, about 54,000 tokens\./);
    expect(text).toMatch(/Usage only, not a price\./);
    expect(text).not.toMatch(/\$|€|£|USD|dollar|cost of/i);
    expect(decodeURIComponent(urls[0]!)).toContain('trigger={"kind":"deal_created"}&actions=brief,notify');
  });

  it("too few calls to measure, and no same-trigger agent, are said in words", async () => {
    vi.useFakeTimers();
    stub([{ body: resp({ steps: [{ kind: "playbook", samples: 2, inputPerCall: null, outputPerCall: null }], perRun: { calls: 1, tokens: null }, runs: null, runsPerMonth: null, perMonth: null }) }]);
    render(<AgentUsageEstimate trigger={{ kind: "call_linked" }} actions={["playbook"]} />);
    await settle();
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/with too few of your company's own deal review calls in the last 90 days to measure its tokens \(2 of 5 needed\)\./);
    expect(text).toMatch(/Each run: at most 1 AI call\./);
    expect(text).toMatch(/No agent of yours has this trigger yet, so there is no recent rate to count a month from\./);
  });

  it("a failed read is held behind Try again, which only reads and says a second failure", async () => {
    vi.useFakeTimers();
    const urls = stub([{ status: 500 }, { status: 500 }, { body: resp() }]);
    render(<AgentUsageEstimate trigger={{ kind: "deal_created" }} actions={["brief"]} />);
    await settle();
    expect(screen.getByRole("alert").textContent).toMatch(/Couldn't estimate what this agent would use\./);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toMatch(/It still did not load\./);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await act(async () => {});
    expect(screen.queryByRole("alert")).toBeNull();
    expect(urls).toHaveLength(3);
  });

  it("a 200 without the estimate is a failed read, not a crash of the editor (review round 81)", async () => {
    vi.useFakeTimers();
    stub([{ body: { agents: [] } }, { body: resp() }]);
    render(<AgentUsageEstimate trigger={{ kind: "deal_created" }} actions={["brief"]} />);
    await settle();
    expect(screen.getByRole("alert").textContent).toMatch(/Couldn't estimate what this agent would use\./);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await act(async () => {});
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/Each run: at most 1 AI call/)).toBeTruthy();
  });

  it("changing the picks hides the older numbers until the new ones land", async () => {
    vi.useFakeTimers();
    stub([{ body: resp() }, { body: resp({ runs: 9, runsPerMonth: 3, perMonth: { calls: 3, tokens: 10800 } }) }]);
    const { rerender } = render(<AgentUsageEstimate trigger={{ kind: "deal_created" }} actions={["brief"]} />);
    await settle();
    expect(document.body.textContent).toMatch(/ran 45 times/);
    rerender(<AgentUsageEstimate trigger={{ kind: "call_linked" }} actions={["brief"]} />);
    expect(document.body.textContent).not.toMatch(/ran 45 times/);
    expect(document.body.textContent).toMatch(/Counting your company's own AI use/);
    await settle();
    expect(document.body.textContent).toMatch(/ran 9 times/);
  });
});
