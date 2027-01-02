// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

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


describe("cross-exam 81: malformed 200s that pass the new shape check", () => {
  const cases: Array<[string, unknown]> = [
    ["no runs/perMonth (an older server)", { estimate: { steps: [], perRun: { calls: 1, tokens: null } }, rules }],
    ["perRun without calls", { estimate: { steps: [], perRun: {}, runs: null }, rules }],
    ["a step without samples/inputPerCall", { estimate: { steps: [{ kind: "brief" }], perRun: { calls: 1, tokens: null }, runs: null }, rules }],
    ["a null step", { estimate: { steps: [null], perRun: { calls: 1, tokens: null }, runs: null }, rules }],
  ];
  for (const [name, body] of cases) {
    it(`${name}: shows the failed line, never throws out of render`, async () => {
      vi.useFakeTimers();
      stub([{ body }]);
      let threw: unknown = null;
      try {
        render(<AgentUsageEstimate trigger={{ kind: "deal_created" }} actions={["brief"]} />);
        await settle();
      } catch (e) {
        threw = e;
      }
      expect(threw).toBeNull();
      expect(screen.queryByRole("alert")?.textContent ?? "").toMatch(/Couldn't estimate/);
    });
  }
});
