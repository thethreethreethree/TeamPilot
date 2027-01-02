"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Gauge } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { ACTION_WORD, ENGINE_WORD, isAiAction, type UsageEstimate } from "@/lib/coach/remote/engage/agentUsage";

/**
 * What the agent being set up would use (Gong gap C-COM-05), shown in the agent editor as its trigger and actions are
 * picked: AI calls and tokens per run, measured from the company's own metered use, and per month at the recent rate of
 * the busiest agent with the same trigger. Usage only, never a price. Read only, so a failed read holds nothing but its
 * own line (saving the agent does not depend on it).
 */
type Resp = { estimate: UsageEstimate; sameTriggerAgents: number; capped: boolean; rules: { days: number; minEngineCalls: number; matchCap: number } };
const num = (x: number) => x.toLocaleString();
/**
 * The whole shape the box reads (cross-exam round 81): a 200 from a proxy page or an older server missing any field is a
 * failed read with Try again, never a crash of the agent editor around it. Pure.
 */
export function isUsageResp(b: unknown): b is Resp {
  const n = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  const nOrNull = (x: unknown) => x === null || n(x);
  const o = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
  if (!o(b) || !o(b.estimate) || !o(b.rules)) return false;
  const e = b.estimate;
  const r = b.rules;
  if (!n(r.days) || !n(r.minEngineCalls)) return false;
  if (!Array.isArray(e.steps) || !e.steps.every((s) => o(s) && typeof s.kind === "string" && s.kind in ACTION_WORD && n(s.samples) && nOrNull(s.inputPerCall) && nOrNull(s.outputPerCall))) return false;
  if (!o(e.perRun) || !n(e.perRun.calls) || !nOrNull(e.perRun.tokens)) return false;
  if (!nOrNull(e.runs) || !nOrNull(e.runsPerMonth)) return false;
  return e.perMonth === null || (o(e.perMonth) && n(e.perMonth.calls) && nOrNull(e.perMonth.tokens));
}
const many = (x: number, one: string, more = `${one}s`) => `${num(x)} ${x === 1 ? one : more}`;

export function AgentUsageEstimate({ trigger, actions }: { trigger: Record<string, unknown>; actions: string[] }) {
  const q = `trigger=${encodeURIComponent(JSON.stringify(trigger))}&actions=${encodeURIComponent(actions.join(","))}`;
  const aiSteps = actions.filter(isAiAction).length;
  const [data, setData] = useState<{ q: string; r: Resp } | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async (query: string) => {
    const mine = ++seq.current;
    try {
      const r = await fetch(`/api/coach/remote/agents/usage-estimate?${query}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const body: unknown = await r.json();
      // A 200 without the whole estimate (a proxy page, an older server) is a failed read (review round 81).
      if (!isUsageResp(body)) throw new Error("bad estimate");
      if (mine !== seq.current) return SUPERSEDED;
      setData({ q: query, r: body });
      setFailed(false);
    } catch (e) {
      if (mine !== seq.current) return SUPERSEDED;
      setFailed(true);
      throw e;
    }
  }, []);
  // Read once the picks settle for a moment, not on every keystroke.
  // No AI step: nothing to measure, so nothing is read.
  useEffect(() => {
    if (aiSteps === 0) return;
    const t = setTimeout(() => void load(q).catch(() => undefined), 400);
    return () => clearTimeout(t);
  }, [q, load, aiSteps]);

  if (!actions.length) return null;
  const box = "rounded-lg border border-default bg-base p-2 text-xs text-secondary";
  if (aiSteps === 0) {
    return <p className={box} aria-live="polite"><Gauge className="mr-1 inline h-3 w-3" aria-hidden />These actions use no AI, so a run of this agent makes no AI calls.</p>;
  }
  // Numbers for older picks are never shown as this agent's: until the read for these picks lands, it says so.
  const r = data && data.q === q ? data.r : null;
  return (
    <div className={box} aria-live="polite">
      <p className="mb-1 font-semibold text-primary"><Gauge className="mr-1 inline h-3 w-3" aria-hidden />What this agent would use</p>
      {failed && <LoadFailedLine onRetry={() => load(q)} className="text-xs text-amber-700 dark:text-amber-300">Couldn&apos;t estimate what this agent would use.</LoadFailedLine>}
      {!r && !failed && <p className="text-muted">Counting your company&apos;s own AI use…</p>}
      {r && (
        <>
          <ul className="space-y-0.5">
            {r.estimate.steps.map((s) => (
              <li key={s.kind}>
                {ACTION_WORD[s.kind]}: at most 1 AI call a run,{" "}
                {s.inputPerCall === null
                  ? `with too few of your company's own ${ENGINE_WORD[s.kind]} calls in the last ${r.rules.days} days to measure its tokens (${num(s.samples)} of ${r.rules.minEngineCalls} needed).`
                  : `about ${num(s.inputPerCall)} tokens in and ${num(s.outputPerCall ?? 0)} out (the average of your company's ${many(s.samples, `${ENGINE_WORD[s.kind]} call`)} in the last ${r.rules.days} days).`}
              </li>
            ))}
          </ul>
          <p className="mt-1">
            Each run: at most {many(r.estimate.perRun.calls, "AI call")}{r.estimate.perRun.tokens !== null ? `, about ${num(r.estimate.perRun.tokens)} tokens` : ""}.
          </p>
          <p className="mt-1">
            {r.estimate.runs === null
              ? "No agent of yours has this trigger yet, so there is no recent rate to count a month from."
              : r.estimate.perMonth === null
                ? `The busiest agent with this same trigger didn't run in the last ${r.rules.days} days, so there is no recent rate to count a month from.`
                : `The busiest agent with this same trigger ran ${many(r.estimate.runs, "time")} in the last ${r.rules.days} days (about ${r.estimate.runsPerMonth} a month). At that rate: at most ${many(r.estimate.perMonth.calls, "AI call")} a month${r.estimate.perMonth.tokens !== null ? `, about ${num(r.estimate.perMonth.tokens)} tokens` : ""}.`}
            {r.capped ? ` Only the newest ${r.rules.matchCap} agents with this trigger were counted.` : ""}
          </p>
          <p className="mt-1 text-[11px] text-muted">Usage only, not a price. Counted from your company&apos;s own metered AI use. A step that already ran on the same calls is skipped, so a run can use less. Conditions you add can make it run less often.</p>
        </>
      )}
    </div>
  );
}
