import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * Revenue R20a (Gong F20.4, "AI-suggested deal updates — accepted or not"): what was decided on each next step of a deal
 * brief (0444 deal_step_decisions). Pure, so the rule is tested on its own and the route checks it before writing.
 *
 *   open      → added (it became a to-do) | declined (the person chose not to act on it)
 *   declined  → reopened (the decline taken back; the step is open again)
 *   added     → nothing: the to-do exists and is managed in Tasks; offering "add" again would make a duplicate
 * The latest allowed row for a step is its state; a row that isn't allowed from where it lands is ignored, so two
 * clicks racing can't put a step in a state the rule forbids.
 */
export type StepDecision = "added" | "declined" | "reopened";
export type StepState = { state: "open" | "added" | "declined"; taskId: string | null; actorId: string | null; at: string | null };
export type DecisionRow = { step: number; decision: StepDecision; task_id: string | null; actor_id: string; created_at: string };

const NEXT: Record<StepState["state"], Partial<Record<StepDecision, StepState["state"]>>> = {
  open: { added: "added", declined: "declined" },
  declined: { reopened: "open" },
  added: {},
};

export function allowedStep(from: StepState["state"], d: StepDecision): boolean {
  return NEXT[from][d] !== undefined;
}

/** Rows oldest first → each step's current state (steps with no row are absent: open). */
export function replaySteps(rows: DecisionRow[]): Record<number, StepState> {
  const out: Record<number, StepState> = {};
  for (const r of rows) {
    const cur = out[r.step]?.state ?? "open";
    const to = NEXT[cur][r.decision];
    if (!to) continue;
    out[r.step] = to === "open" ? { state: "open", taskId: null, actorId: r.actor_id, at: r.created_at } : { state: to, taskId: r.task_id, actorId: r.actor_id, at: r.created_at };
  }
  return out;
}


/**
 * A brief's step decisions, read through the CALLER's client (0444's select policy: anyone who can see the deal), every
 * row in order, replayed. "failed" on any read error — the panel then says it can't tell what was decided rather than
 * offering "Add as to-do" on a step that may already be one.
 */
export async function readStepDecisions(db: SupabaseClient, briefId: number): Promise<Record<number, StepState> | "failed"> {
  const { data, error } = await fetchAllPagedResult<DecisionRow>(
    (f, t) => db.from("deal_step_decisions").select("step, decision, task_id, actor_id, created_at").eq("brief_id", briefId).order("id", { ascending: true }).range(f, t),
    { label: "deal step decisions", maxRows: 10_000 },
  );
  if (error) return "failed";
  return replaySteps(data ?? []);
}

/**
 * Revenue R20b (Gong F20.4, "next steps from this and last week's calls"): which call a next step comes from. The brief
 * reads the deal's newest calls; a step resting only on calls more than two weeks old is marked as such, so an old
 * suggestion isn't taken for a fresh one. `day` is the newest cited call's date (YYYY-MM-DD); null when none of its
 * calls' dates is known (then nothing is claimed). Pure.
 */
export const RECENT_DAYS = 14;
export function stepSource(
  cites: Array<{ sessionId: string }>,
  callDates: Record<string, string>,
  today: string,
  /** The calendar day of a call's start, in the same zone as `today` (review 2026-12-15: the brief read both in UTC, so a Manila morning call was "the Dec 2 call" on Dec 3). UTC by default. */
  dayOf: (iso: string) => string = (iso) => iso.slice(0, 10),
): { day: string; old: boolean } | null {
  const days = cites.map((c) => callDates[c.sessionId]).filter((d): d is string => !!d).map(dayOf).sort();
  const day = days.at(-1);
  if (!day) return null;
  const ageDays = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000;
  return { day, old: ageDays > RECENT_DAYS };
}
