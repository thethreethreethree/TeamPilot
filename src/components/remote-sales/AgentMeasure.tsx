"use client";

import { useCallback, useState } from "react";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import type { AgentMeasure as Measure } from "@/lib/coach/remote/engage/agentMeasure";

/**
 * What followed an agent's runs (Gong gap C-PLAT-07, "Revenue Harness Measure"), under each agent in Engage → Agents.
 * Read only when opened (one bounded read, agents/[id]/measure). Counts only, in words: its runs and actions, where its
 * owner approved or declined it, what people did with its to-dos and suggested next steps, and where the deals it acted
 * on are now — always said as what followed, never as what the agent caused.
 */
type Answer = { days: number; since: string; capped: boolean; runCap: number; measure: Measure };
const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString()} ${x === 1 ? one : many}`;

export function AgentMeasure({ agentId, agentName }: { agentId: string; agentName: string }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<30 | 90>(90);
  const [data, setData] = useState<Answer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (d: 30 | 90) => {
    setLoading(true);
    try {
      const r = await fetch(`/api/coach/remote/agents/${agentId}/measure?days=${d}`, { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as Answer & { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't count what followed this agent's runs.");
      setData(j);
      setFailed(null);
    } catch (e) {
      setFailed(e instanceof Error && e.message ? e.message : "Couldn't count what followed this agent's runs.");
      throw e;
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !data && !loading) load(days).catch(() => undefined);
  };
  const pick = (d: 30 | 90) => {
    setDays(d);
    load(d).catch(() => undefined);
  };

  const m = data?.measure;
  return (
    <div className="mt-1">
      <button type="button" aria-expanded={open} onClick={toggle} className="inline-flex items-center gap-1 text-secondary hover:text-primary">
        {open ? <ChevronDown className="h-3 w-3" aria-hidden /> : <ChevronRight className="h-3 w-3" aria-hidden />} What followed its runs
      </button>
      {open && (
        <div className="mt-1 space-y-1 rounded-lg border border-default bg-base p-2">
          <div className="flex flex-wrap items-center gap-2">
            <select value={days} onChange={(e) => pick(Number(e.currentTarget.value) as 30 | 90)} aria-label={`Period for what followed ${agentName}`} className="rounded-lg border border-default bg-base px-2 py-0.5 text-xs text-primary">
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
            {loading && <Loader2 className="h-3 w-3 animate-spin text-muted" aria-label="Counting" />}
          </div>
          {failed && <LoadFailedLine onRetry={() => load(days)} className="text-xs text-amber-700 dark:text-amber-300">{failed}{data ? " What is shown is from the last count." : ""}</LoadFailedLine>}
          {m && (
            <ul className="space-y-0.5 text-secondary">
              <li>
                <span className="font-semibold text-primary">Runs:</span> {n(m.runs.total, "run")} since {data.since}
                {m.runs.total > 0 && <> — acted on {m.runs.acted}, skipped {m.runs.skipped}{m.runs.waiting ? `, waiting for approval ${m.runs.waiting}` : ""}</>}
                {m.runs.tests > 0 && <> ({n(m.runs.tests, "test")} not counted)</>}.
              </li>
              {m.runs.total > 0 && (
                <li>
                  <span className="font-semibold text-primary">Actions:</span> {m.actions.done} done, {m.actions.notDone} not done{m.actions.waiting ? `, ${m.actions.waiting} waiting for approval` : ""}.
                </li>
              )}
              {m.approvals.approved + m.approvals.declined + m.approvals.undecided > 0 && (
                <li>
                  <span className="font-semibold text-primary">Its owner&apos;s calls:</span> approved {m.approvals.approved}, declined {m.approvals.declined}{m.approvals.undecided ? `, not decided yet ${m.approvals.undecided}` : ""}. A decline is a person choosing not to do what the agent proposed.
                </li>
              )}
              {(m.todos.added > 0 || m.todos.untracked > 0) && (
                <li>
                  <span className="font-semibold text-primary">To-dos it added:</span> {m.todos.added}
                  {m.todos.added > 0 && <> — completed {m.todos.completed}, marked not doing {m.todos.notDoing}, still open {m.todos.open}{m.todos.notVisible ? `, not visible to you ${m.todos.notVisible}` : ""}</>}.
                  {m.todos.untracked > 0 && <> {n(m.todos.untracked, "earlier to-do")} {m.todos.untracked === 1 ? "wasn't" : "weren't"} linked to this agent when made, so {m.todos.untracked === 1 ? "it isn't" : "they aren't"} counted.</>}
                </li>
              )}
              {(m.steps.briefs > 0 || m.steps.briefsUntracked > 0) && (
                <li>
                  <span className="font-semibold text-primary">Next steps it suggested:</span> {n(m.steps.suggested, "step")} on {n(m.steps.briefs, "deal brief")}
                  {m.steps.suggested > 0 && <> — added as a to-do {m.steps.added}, not doing {m.steps.notDoing}, no decision yet {m.steps.undecided}</>}
                  {m.steps.briefsNotVisible ? `; ${n(m.steps.briefsNotVisible, "brief")} not visible to you` : ""}.
                  {m.steps.briefsUntracked > 0 && <> {n(m.steps.briefsUntracked, "earlier brief")} {m.steps.briefsUntracked === 1 ? "wasn't" : "weren't"} linked to this agent when written, so {m.steps.briefsUntracked === 1 ? "its steps aren't" : "their steps aren't"} counted.</>}
                </li>
              )}
              {m.deals.actedOn > 0 && (
                <li>
                  <span className="font-semibold text-primary">Deals it acted on:</span> {m.deals.actedOn} — now won {m.deals.won}, lost {m.deals.lost}, open {m.deals.open}{m.deals.notVisible ? `, not visible to you ${m.deals.notVisible}` : ""}.
                </li>
              )}
              {data.capped && <li>Counted the newest {data.runCap.toLocaleString()} runs in the period; older runs in it are not included.</li>}
              <li className="text-muted">These are counts of what happened after its runs, not what the agent caused: people worked these deals too.</li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
