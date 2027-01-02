/**
 * Natural-language agent creation (Gong gap C-AI-18: "no natural-language agent creation"; founder standing go-ahead
 * 2026-12-13). A manager says in plain words what an agent should do; the AI proposes its trigger, conditions and
 * actions; the proposal opens in the agent editor and nothing is saved until the manager presses Save there (§3.3: the
 * AI drafts, the manager decides) — through the same checks as an agent they build by hand.
 *
 * The model never sees or writes an id: the company's trackers, flows and reps are listed as T1, F1, R1 … and mapped
 * back here, so a proposal can only point at things that exist and that this manager may use. Every proposal passes
 * TriggerZ / ActionZ (the agents route's own schema); an action that doesn't is dropped and counted. Pure, so tested.
 */
import { ActionZ, CALL_OUTCOME_KEYS, TriggerZ } from "./agentSchema";
import { CATEGORY_REASONS, DEAL_CATEGORIES } from "../revenue/dealCategory";
import type { Action, TriggerWithWhen } from "./agents";
import { parseJsonReply } from "@/lib/llm/parseJsonReply";

export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 1000;

export type DraftRefs = { trackers: Array<{ id: string; name: string }>; flows: Array<{ id: string; name: string }>; reps: Array<{ id: string; name: string }> };

export const AGENT_DRAFT_SYSTEM = `You turn a sales manager's plain description of an automation into ONE agent for their sales tool. Answer as JSON only.

Return exactly: {"name": "<short agent name, at most 60 characters>", "trigger": {...}, "actions": [{...}, ...]}

trigger — exactly one of:
  {"kind": "deal_stage", "status": "open"|"won"|"lost" (optional), "label": "<stage name>" (optional; at least one of the two)}
  {"kind": "tracker_heard", "tracker": "<T number from the list>"}
  {"kind": "close_date_near", "days": <1-60>}
  {"kind": "deal_gone_quiet"}
  {"kind": "next_call_tomorrow"}
  {"kind": "call_linked"}
  {"kind": "deal_created"}  a new deal is added
  {"kind": "collateral_opened"}  the buyer opens collateral (a deck, a case study) the rep sent from the deal
  {"kind": "deal_at_risk"}  an open deal turns at risk (two or more of its warnings, not counting a missing amount or to-do; checked when the deal is edited, when a call on it is analyzed, and each night)
  {"kind": "account_disengaging"}  an account turns Disengaging (engaged before, then no call or reply for 30 days; checked each night); it runs on the account's open deal with the most at stake, or its latest won deal
  {"kind": "comment_tagged", "tag": "<1-40 of a-z, 0-9, _ or -, no #>"}  a manager's comment on a deal's call uses #tag
  {"kind": "contact_added", "role": "decision_maker"|"champion"|"user" (optional)}
  {"kind": "field_changed", "field": "amount"|"close_date"}
  {"kind": "call_outcome", "outcomes": [<one or more of: ${CALL_OUTCOME_KEYS.join(", ")}>]}
Any trigger may add "when": {"min_amount": <number>, "reps": ["<R number>", ...], "stages": ["<stage name>", ...]} — only when the description asks for it.
With two or more conditions they must all hold; add "match": "any" only when the description says any one of them is enough (either … or …).

actions — 1 to 5, in order, each one of:
  {"kind": "brief"}  write the deal brief
  {"kind": "playbook"}  read the playbook from the deal's calls
  {"kind": "fields"}  fill the AI fields from the deal's calls
  {"kind": "notify", "to": "rep"|"owner"}  tell the deal's rep, or the manager who owns the agent ("me")
  {"kind": "todo", "title": "<at most 200 characters>", "due_days": <0-365>}
  {"kind": "add_to_flow", "flow": "<F number from the list>", "role": "decision_maker"|"champion"|"user" (optional)}
  {"kind": "set_category", "category": ${DEAL_CATEGORIES.map((c) => `"${c}"`).join("|")}, "reason": ${CATEGORY_REASONS.map((c) => `"${c}"`).join("|")}}
  {"kind": "webhook"}  send it to the company's webhook

- Use only what the description asks for. Don't add actions it didn't mention.
- Name trackers, flows and reps ONLY by their number from the lists given. If the description needs one that isn't
  listed, leave that part out.
- No preamble, no markdown.`;

/** The description and the company's lists, as the model sees them. */
export function agentDraftPrompt(description: string, refs: DraftRefs): string {
  const list = (p: string, xs: Array<{ name: string }>) => (xs.length ? xs.map((x, i) => `${p}${i + 1}: ${x.name}`).join("\n") : "(none)");
  return `Trackers:\n${list("T", refs.trackers)}\n\nFlows:\n${list("F", refs.flows)}\n\nReps:\n${list("R", refs.reps)}\n\nWhat the manager wants:\n"""\n${description}\n"""`;
}

const ref = (v: unknown, p: string, xs: Array<{ id: string }>): string | null => {
  const m = typeof v === "string" ? new RegExp(`^${p}(\\d{1,3})$`, "i").exec(v.trim()) : null;
  return m ? (xs[Number(m[1]) - 1]?.id ?? null) : null;
};

/**
 * The model's answer, checked and mapped to ids: null when the trigger can't be made valid (the manager is told it
 * couldn't tell when the agent should run); actions that fail ActionZ or name an unknown flow are dropped and counted;
 * at least one action must survive.
 */
export function parseAgentDraft(text: string, refs: DraftRefs): { name: string; trigger: TriggerWithWhen; actions: Action[]; dropped: number; repsMissing: number } | null {
  let j: unknown;
  try {
    j = parseJsonReply(text);
  } catch {
    return null;
  }
  const o = (j ?? {}) as { name?: unknown; trigger?: unknown; actions?: unknown };
  const t = { ...((o.trigger ?? {}) as Record<string, unknown>) };
  if (t.kind === "tracker_heard") {
    t.tracker_id = ref(t.tracker, "T", refs.trackers);
    delete t.tracker;
  }
  // Reps named but not on the list are counted, never silently dropped: with none left, the agent would run for every
  // rep (review 2026-12-13), so the editor says so and the manager picks them.
  let repsMissing = 0;
  if (t.when && typeof t.when === "object") {
    const w = { ...(t.when as Record<string, unknown>) };
    if (Array.isArray(w.reps)) {
      const ids = w.reps.map((r) => ref(r, "R", refs.reps)).filter((x): x is string => !!x);
      repsMissing = w.reps.length - ids.length;
      if (ids.length) w.reps = [...new Set(ids)];
      else delete w.reps;
    }
    // 0552: "any" only joins two or more conditions; anything else falls back to all (the narrower reading), so a
    // draft is never refused, or widened, over how its conditions combine.
    const count = (w.min_amount !== undefined ? 1 : 0) + (w.reps !== undefined ? 1 : 0) + (w.stages !== undefined ? 1 : 0);
    if (w.match !== "any" || count < 2) delete w.match;
    t.when = count === 0 ? undefined : w;
    if (t.when === undefined) delete t.when;
  }
  const trig = TriggerZ.safeParse(t);
  // A deal_stage trigger with neither a status nor a stage name would run on every stage change: not a proposal.
  if (!trig.success || (trig.data.kind === "deal_stage" && !trig.data.status && !trig.data.label)) return null;
  let dropped = 0;
  const actions: Action[] = [];
  for (const a of Array.isArray(o.actions) ? o.actions : []) {
    const x = { ...((a ?? {}) as Record<string, unknown>) };
    if (x.kind === "add_to_flow") {
      x.flow_id = ref(x.flow, "F", refs.flows);
      delete x.flow;
    }
    const p = ActionZ.safeParse(x);
    if (!p.success || actions.length >= 5 || actions.some((k) => k.kind === p.data.kind)) {
      dropped++;
      continue;
    }
    actions.push(p.data as Action);
  }
  if (!actions.length) return null;
  const name = typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 80) : "New agent";
  return { name, trigger: trig.data as TriggerWithWhen, actions, dropped, repsMissing };
}
