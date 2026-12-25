/**
 * What an agent would use, said while it is being set up (Gong gap C-COM-05: "When configuring an agent, in-product
 * guidance provides an estimate of the ongoing agent cost."). Pure. Usage only, never money: calls and tokens, measured
 * from the company's OWN metered AI use (ai_usage, summed by rss_ai_usage_by_month), never a list price or a guess.
 *
 *   · Per run: each AI step of an agent makes at most one AI call (writeDealBrief, reviewPlaybook, fillAiFields and
 *     askCoach each call their engine once), so a run uses at most one call per AI step. Its tokens are the company's
 *     own average per call of that engine over USAGE_DAYS, shown only with MIN_ENGINE_CALLS calls to average. A step
 *     that already ran on the same calls skips (agents' readBefore), so a run can use less, never more.
 *   · Per month: the trigger's recent rate, from the record — the runs of the company's agents with this SAME trigger
 *     over USAGE_DAYS (not tests, not the run that carries out an approval). No such agent: no rate, so no monthly
 *     figure, and the screen says why.
 */
export const USAGE_DAYS = 90;
export const MIN_ENGINE_CALLS = 5;
export const ACTION_ENGINE = { brief: "rss_deal_brief", playbook: "rss_deal_review", fields: "rss_deal_fields", on_demand: "rss_ask_coach" } as const;
export type AiActionKind = keyof typeof ACTION_ENGINE;
export const ACTION_WORD: Record<AiActionKind, string> = { brief: "Deal brief", playbook: "Playbook read", fields: "AI fields", on_demand: "On-demand agent" };
export const ENGINE_WORD: Record<AiActionKind, string> = { brief: "deal brief", playbook: "deal review", fields: "AI field", on_demand: "Ask about calls" };
export const isAiAction = (k: string): k is AiActionKind => Object.prototype.hasOwnProperty.call(ACTION_ENGINE, k);

export type EngineUse = { calls: number; inputTokens: number; outputTokens: number };
export type StepEstimate = { kind: AiActionKind; samples: number; inputPerCall: number | null; outputPerCall: number | null };

/** A trigger compared without its conditions, key order ignored: two agents with this match fire on the same events. */
export function triggerKey(t: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).filter((k) => k !== "when").sort().map((k) => [k, sort((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(sort(t));
}

export function estimateAgentUsage(i: { actions: string[]; use: Map<string, EngineUse>; runs: number | null; days?: number }) {
  const days = i.days ?? USAGE_DAYS;
  const kinds = [...new Set(i.actions.filter(isAiAction))];
  const steps: StepEstimate[] = kinds.map((kind) => {
    const u = i.use.get(ACTION_ENGINE[kind]) ?? { calls: 0, inputTokens: 0, outputTokens: 0 };
    const enough = u.calls >= MIN_ENGINE_CALLS;
    return { kind, samples: u.calls, inputPerCall: enough ? Math.round(u.inputTokens / u.calls) : null, outputPerCall: enough ? Math.round(u.outputTokens / u.calls) : null };
  });
  const measured = steps.length > 0 && steps.every((s) => s.inputPerCall !== null);
  const perRun = { calls: steps.length, tokens: measured ? steps.reduce((a, s) => a + (s.inputPerCall ?? 0) + (s.outputPerCall ?? 0), 0) : null };
  const runsPerMonth = i.runs === null ? null : Math.round((i.runs / days) * 30 * 10) / 10;
  const perMonth =
    runsPerMonth === null || i.runs === 0
      ? null
      : { calls: Math.round(runsPerMonth * perRun.calls), tokens: perRun.tokens === null ? null : Math.round(runsPerMonth * perRun.tokens) };
  return { days, steps, perRun, runs: i.runs, runsPerMonth, perMonth };
}
export type UsageEstimate = ReturnType<typeof estimateAgentUsage>;
