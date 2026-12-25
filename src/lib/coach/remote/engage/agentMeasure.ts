import { replaySteps, type StepDecision } from "../revenue/dealSteps";

/**
 * What followed an agent's runs (Gong gap C-PLAT-07, "Revenue Harness Measure": "measurement creates constant feedback,
 * folding outcomes back into the Revenue Graph" / "a test of whether agent logic succeeded and where human judgment
 * overrode the recommendation"). Pure: the route reads the record through the caller's own client, this counts.
 *
 * COUNTED, NOT JUDGED. Every number is a count from the record: the agent's runs and what each action did (agent_runs),
 * its owner's approve / decline decisions (agent_run_decisions, 0508), what people did with the to-dos it added (the
 * to-do's status now) and with the next steps of the deal briefs it wrote ("added" / "not doing", deal_step_decisions,
 * 0444), and where the deals it acted on are now (won / lost / open). These are what FOLLOWED, never what the agent
 * caused: a won deal had people working it too. There is no score and no verdict.
 *
 * A to-do or brief is followed only when its run kept which one it made (`ref`, from 2026-12-26); earlier ones are
 * counted as "not tracked", never guessed from titles. Anything the reader can't open (a deal outside their tree, a
 * to-do they can't see) is counted as such, so totals still add up.
 */
export const WAITING_SKIP = "Waiting for approval";

export type MeasureRun = { id: number; prospect_id: string | null; test: boolean; ok: boolean; skipped: string | null; results: Array<{ kind: string; ok: boolean; detail?: string; ref?: string }>; approves_run: number | null };
export type MeasureInput = {
  runs: MeasureRun[];
  decisions: Array<{ run_id: number; decision: string }>;
  /** A to-do's status now, by id; absent = the reader can't see it. */
  taskStatus: Map<string, string | null>;
  /** Each brief's number of next steps and the latest decision per step, by id; absent = the reader can't see it. */
  briefs: Map<string, { steps: number; latest: Map<number, string> }>;
  /** A deal's status now, by id; absent = the reader can't open it. */
  dealStatus: Map<string, string>;
};

const DONE_TASK = new Set(["Completed"]);
const NOT_DOING_TASK = new Set(["Cancelled"]);
const BRIEF_MADE = /^(Wrote the deal brief|The brief for these calls already existed)/;

export function measureAgent(i: MeasureInput) {
  const real = i.runs.filter((r) => !r.test);
  const decided = new Map(i.decisions.map((d) => [d.run_id, d.decision]));
  const waitingRuns = real.filter((r) => r.skipped === WAITING_SKIP);
  // A run that carried out an approval (approves_run) acted; a waiting run itself acted on nothing.
  const acted = real.filter((r) => r.skipped === null && r.results.length > 0);
  const skipped = real.filter((r) => r.skipped !== null && r.skipped !== WAITING_SKIP);

  const actions = { done: 0, notDone: 0, waiting: 0 };
  for (const r of acted) for (const a of r.results) {
    if (a.ok) actions.done += 1;
    else actions.notDone += 1;
  }
  for (const r of waitingRuns) if (!decided.has(r.id)) actions.waiting += r.results.filter((a) => a.ok).length;

  const approvals = { approved: 0, declined: 0, undecided: 0 };
  for (const r of waitingRuns) {
    const d = decided.get(r.id);
    if (d === "approve") approvals.approved += 1;
    else if (d === "decline") approvals.declined += 1;
    else approvals.undecided += 1;
  }

  const todos = { added: 0, completed: 0, notDoing: 0, open: 0, notVisible: 0, untracked: 0 };
  const taskIds = new Set<string>();
  const briefIds = new Set<string>();
  let untrackedBriefs = 0;
  for (const r of acted) {
    for (const a of r.results) {
      if (!a.ok) continue;
      if (a.kind === "todo") {
        if (a.ref) taskIds.add(a.ref);
        else todos.untracked += 1;
      }
      // A brief that exists (written now, or already there for these calls); "nothing to brief" and "AI is off" made none.
      if (a.kind === "brief") {
        if (a.ref) briefIds.add(a.ref);
        else if (BRIEF_MADE.test(a.detail ?? "")) untrackedBriefs += 1;
      }
    }
  }
  for (const id of taskIds) {
    todos.added += 1;
    if (!i.taskStatus.has(id)) todos.notVisible += 1;
    else {
      const s = i.taskStatus.get(id) ?? "To Do";
      if (DONE_TASK.has(s)) todos.completed += 1;
      else if (NOT_DOING_TASK.has(s)) todos.notDoing += 1;
      else todos.open += 1;
    }
  }

  const steps = { briefs: briefIds.size, suggested: 0, added: 0, notDoing: 0, undecided: 0, briefsNotVisible: 0, briefsUntracked: untrackedBriefs };
  for (const id of briefIds) {
    const b = i.briefs.get(id);
    if (!b) {
      steps.briefsNotVisible += 1;
      continue;
    }
    steps.suggested += b.steps;
    for (let s = 0; s < b.steps; s += 1) {
      const d = b.latest.get(s);
      if (d === "added") steps.added += 1;
      else if (d === "declined") steps.notDoing += 1;
      else steps.undecided += 1; // no decision, or a decline taken back (reopened)
    }
  }

  const dealIds = new Set(acted.map((r) => r.prospect_id).filter((x): x is string => !!x));
  const deals = { actedOn: dealIds.size, won: 0, lost: 0, open: 0, notVisible: 0 };
  for (const id of dealIds) {
    const s = i.dealStatus.get(id);
    if (s === undefined) deals.notVisible += 1;
    else if (s === "won") deals.won += 1;
    else if (s === "lost") deals.lost += 1;
    else deals.open += 1;
  }

  return {
    runs: { total: real.length, acted: acted.length, skipped: skipped.length, waiting: waitingRuns.filter((r) => !decided.has(r.id)).length, tests: i.runs.length - real.length },
    actions,
    approvals,
    todos,
    steps,
    deals,
  };
}
export type AgentMeasure = ReturnType<typeof measureAgent>;

/** Each brief's next-step count and each step's state now (deal_step_decisions rows, replayed by dealSteps' one rule). */
export function briefSteps(briefs: Array<{ id: number | string; brief: unknown }>, decisions: Array<{ id: number; brief_id: number | string; step: number; decision: string; task_id?: string | null; actor_id?: string; created_at?: string }>) {
  const out = new Map<string, { steps: number; latest: Map<number, string> }>();
  for (const b of briefs) {
    const next = (b.brief as { next?: unknown } | null)?.next;
    const rows = decisions
      .filter((d) => String(d.brief_id) === String(b.id))
      .sort((x, y) => x.id - y.id)
      .map((d) => ({ step: Number(d.step), decision: d.decision as StepDecision, task_id: d.task_id ?? null, actor_id: d.actor_id ?? "", created_at: d.created_at ?? "" }));
    const state = replaySteps(rows);
    out.set(String(b.id), { steps: Array.isArray(next) ? next.length : 0, latest: new Map(Object.entries(state).map(([k, v]) => [Number(k), v.state])) });
  }
  return out;
}
