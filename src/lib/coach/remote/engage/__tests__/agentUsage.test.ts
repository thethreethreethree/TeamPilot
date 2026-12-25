import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTION_ENGINE, estimateAgentUsage, MIN_ENGINE_CALLS, triggerKey } from "../agentUsage";

/** C-COM-05: what an agent would use, from the company's own metered use. Usage only, never money. */
const use = (o: Record<string, [number, number, number]>) => new Map(Object.entries(o).map(([e, [calls, inputTokens, outputTokens]]) => [e, { calls, inputTokens, outputTokens }]));

describe("estimateAgentUsage", () => {
  it("per run: one AI call per AI step, tokens averaged from the company's own calls; non-AI steps use none", () => {
    const e = estimateAgentUsage({ actions: ["brief", "notify", "todo", "fields"], use: use({ rss_deal_brief: [10, 30_000, 6_000], rss_deal_fields: [5, 10_000, 2_500] }), runs: null });
    expect(e.steps).toEqual([
      { kind: "brief", samples: 10, inputPerCall: 3_000, outputPerCall: 600 },
      { kind: "fields", samples: 5, inputPerCall: 2_000, outputPerCall: 500 },
    ]);
    expect(e.perRun).toEqual({ calls: 2, tokens: 6_100 });
    expect(e.perMonth).toBeNull();
  });

  it("too few of the company's own calls to average: no token figure for the step, and none for the run", () => {
    const e = estimateAgentUsage({ actions: ["brief", "playbook"], use: use({ rss_deal_brief: [10, 30_000, 6_000], rss_deal_review: [MIN_ENGINE_CALLS - 1, 8_000, 800] }), runs: 30 });
    expect(e.steps[1]).toEqual({ kind: "playbook", samples: MIN_ENGINE_CALLS - 1, inputPerCall: null, outputPerCall: null });
    expect(e.perRun).toEqual({ calls: 2, tokens: null });
    expect(e.perMonth).toEqual({ calls: 20, tokens: null });
  });

  it("per month at the trigger's recent rate (runs over 90 days, as a 30-day month)", () => {
    const e = estimateAgentUsage({ actions: ["brief"], use: use({ rss_deal_brief: [10, 30_000, 6_000] }), runs: 45 });
    expect(e.runsPerMonth).toBe(15);
    expect(e.perMonth).toEqual({ calls: 15, tokens: 54_000 });
    expect(estimateAgentUsage({ actions: ["brief"], use: use({}), runs: 0 }).perMonth).toBeNull();
  });

  it("the same step twice is one step", () => {
    expect(estimateAgentUsage({ actions: ["brief", "brief"], use: use({}), runs: null }).perRun.calls).toBe(1);
  });
});

describe("triggerKey", () => {
  it("ignores conditions and key order, but not the trigger's own settings", () => {
    expect(triggerKey({ kind: "deal_stage", status: "won", when: { min_amount: 5 } })).toBe(triggerKey({ status: "won", kind: "deal_stage" }));
    expect(triggerKey({ kind: "deal_stage", status: "won" })).not.toBe(triggerKey({ kind: "deal_stage", status: "lost" }));
  });
});

describe("drift guard (CLAUDE.md §2.2)", () => {
  it("each AI step's engine is the one its run function calls, once", () => {
    const claude = readFileSync(join(process.cwd(), "src/lib/claude.ts"), "utf8");
    const bodyOf = (fn: string) => { const i = claude.indexOf(`export async function ${fn}(`); return claude.slice(i, claude.indexOf("\nexport ", i + 10)); };
    expect(bodyOf("dealBriefCoach")).toContain(`engine: "${ACTION_ENGINE.brief}"`);
    expect(bodyOf("dealReviewCoach")).toContain(`engine: "${ACTION_ENGINE.playbook}"`);
    expect(bodyOf("aiFieldsCoach")).toContain(`engine: "${ACTION_ENGINE.fields}"`);
    expect(bodyOf("askCoachTurn")).toContain(`engine: "${ACTION_ENGINE.on_demand}"`);
    const count = (file: string, call: string) => readFileSync(join(process.cwd(), file), "utf8").split(call).length - 1;
    expect(count("src/lib/coach/remote/revenue/dealBriefRun.ts", "await dealBriefCoach(")).toBe(1);
    expect(count("src/lib/coach/remote/revenue/playbookReview.ts", "await dealReviewCoach(")).toBe(1);
    expect(count("src/lib/coach/remote/revenue/aiFieldsRun.ts", "await aiFieldsCoach(")).toBe(1);
  });
});
