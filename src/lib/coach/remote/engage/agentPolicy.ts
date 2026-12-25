import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * C-PLAT-03: a company's agent policy — what a company admin decides for every agent in the company:
 *   · blocked — action kinds agents may not take at all; a run skips them and says so.
 *   · approval — action kinds that always wait for the agent owner's approval (the existing approval path), whatever the agent's own
 *     needs_approval says.
 * No policy row means no company limits. The decision is made ONCE, here (agentPolicyVerdict), and the runner, the save
 * check and the screen all branch on its verdict (CLAUDE.md §2.2) — none re-derives it from the lists.
 */

/** Every action kind an agent may have: agentSchema.ts ActionZ and the policy table's rss_agent_action_kinds_ok (a test holds all three together). */
export const AGENT_ACTION_KINDS = ["brief", "notify", "todo", "webhook", "playbook", "fields", "add_to_flow", "set_category", "on_demand"] as const;
export type AgentActionKind = (typeof AGENT_ACTION_KINDS)[number];

/** What agents would do, in words that follow "let agents …". */
export const ACTION_KIND_WORD: Record<AgentActionKind, string> = {
  brief: "write the deal brief",
  notify: "send notifications",
  todo: "add to-dos",
  webhook: "send webhooks to other systems",
  playbook: "read the playbook from a deal's calls",
  fields: "fill the AI fields from a deal's calls",
  add_to_flow: "add a deal's contacts to a flow",
  set_category: "change a deal's forecast category",
  on_demand: "run on-demand agents and keep their answers as deal notes",
};

export type AgentPolicy = { blocked: AgentActionKind[]; approval: AgentActionKind[]; setAt: string | null; setBy: string | null };

const isKind = (x: unknown): x is AgentActionKind => typeof x === "string" && (AGENT_ACTION_KINDS as readonly string[]).includes(x);

/** A stored row → a policy. An unknown kind (a newer server's) is left out rather than trusted. Pure. */
export function parsePolicyRow(row: { blocked_actions?: unknown; approval_actions?: unknown; created_at?: unknown; set_by?: unknown }): AgentPolicy {
  const list = (v: unknown) => [...new Set(Array.isArray(v) ? v.filter(isKind) : [])];
  const blocked = list(row.blocked_actions);
  return {
    blocked,
    // A kind is never both (the table's check); if it ever were, blocked wins — nothing runs that the admin blocked.
    approval: list(row.approval_actions).filter((k) => !blocked.includes(k)),
    setAt: typeof row.created_at === "string" ? row.created_at : null,
    setBy: typeof row.set_by === "string" ? row.set_by : null,
  };
}

/** The policy the client sends (PUT), checked: known kinds only, each once, none both. null with a sentence when not. */
export function parsePolicyInput(body: { blocked?: unknown; approval?: unknown }): { blocked: AgentActionKind[]; approval: AgentActionKind[] } | { error: string } {
  if (!Array.isArray(body.blocked) || !Array.isArray(body.approval)) return { error: "Send the actions agents may not take and the ones that wait for approval." };
  if (![...body.blocked, ...body.approval].every(isKind)) return { error: "One of those actions isn't an agent action." };
  const blocked = [...new Set(body.blocked as AgentActionKind[])];
  const approval = [...new Set(body.approval as AgentActionKind[])];
  if (blocked.some((k) => approval.includes(k))) return { error: "An action can't be both not allowed and waiting for approval." };
  // Kept in the fixed order, so the same choice always reads the same.
  const order = (ks: AgentActionKind[]) => AGENT_ACTION_KINDS.filter((k) => ks.includes(k));
  return { blocked: order(blocked), approval: order(approval) };
}

const MISSING = new Set(["PGRST205", "42P01"]);

/**
 * The company's policy now: its newest row. null = no row (no company limits) — and also when the table isn't there yet,
 * since then nobody can have set one (logged). "failed" on any other failure: the caller refuses rather than act
 * without knowing what the admin decided.
 */
export async function readAgentPolicy(db: SupabaseClient, companyId: string): Promise<AgentPolicy | null | "failed"> {
  try {
    const { data, error } = await db.from("company_agent_policies").select("blocked_actions, approval_actions, set_by, created_at").eq("company_id", companyId).order("id", { ascending: false }).limit(1);
    if (error) {
      if (MISSING.has(String((error as { code?: unknown }).code ?? ""))) {
        console.error(`[agent-policy] company_agent_policies is missing (0597 not applied): company=${companyId} runs with no company limits`);
        return null;
      }
      console.error(`[agent-policy] read failed company=${companyId}: ${error.message}`);
      return "failed";
    }
    const row = (Array.isArray(data) ? data[0] : null) as Parameters<typeof parsePolicyRow>[0] | undefined;
    return row ? parsePolicyRow(row) : null;
  } catch (err) {
    console.error(`[agent-policy] read threw company=${companyId}: ${err instanceof Error ? err.message : String(err)}`);
    return "failed";
  }
}

/**
 * THE verdict (CLAUDE.md §2.2): what an agent with these actions may do under this policy. Pure.
 *   run — the actions it may take, in its order; blocked — the ones the policy refuses;
 *   waiting — the ones it may take that the policy makes wait; none — nothing is left to run;
 *   companyWait — the policy makes a remaining action wait for approval;
 *   wait — its runs wait for the owner's approval (its own setting, or the company's).
 */
export type PolicyVerdict<A extends { kind: string }> = { run: A[]; blocked: A[]; waiting: A[]; none: boolean; companyWait: boolean; wait: boolean };

export function agentPolicyVerdict<A extends { kind: string }>(policy: AgentPolicy | null, agent: { actions: A[]; needs_approval?: boolean | null }): PolicyVerdict<A> {
  const blockedKinds = new Set<string>(policy?.blocked ?? []);
  const approvalKinds = new Set<string>(policy?.approval ?? []);
  const run = agent.actions.filter((a) => !blockedKinds.has(a.kind));
  const blocked = agent.actions.filter((a) => blockedKinds.has(a.kind));
  const none = run.length === 0;
  const waiting = run.filter((a) => approvalKinds.has(a.kind));
  const companyWait = waiting.length > 0;
  return { run, blocked, waiting, none, companyWait, wait: !none && (agent.needs_approval === true || companyWait) };
}

const kindWord = (k: string) => (isKind(k) ? ACTION_KIND_WORD[k] : k);
/** "a, b or c". */
const orList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
/** "a, b and c". */
const andList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const kindsOf = (as: Array<{ kind: string }>) => [...new Set(as.map((a) => a.kind))];

/** What a run records for an action the policy refused. */
export const blockedDetail = (kind: string) => `Not done: your company's agent policy doesn't let agents ${kindWord(kind)}.`;
/** What a run records when the policy refuses every one of its actions. */
export const POLICY_NONE = "Your company's agent policy doesn't let agents do any of this agent's actions, so it didn't act.";
/** What a run records when the policy couldn't be read (nothing acts without knowing what the admin decided). */
export const POLICY_UNREAD = "Couldn't read your company's agent policy, so it didn't act.";

/** Saving an agent whose every action the policy refuses: refused, in these words. */
export function policySaveRefusal(v: PolicyVerdict<{ kind: string }>): string {
  return `Your company's agent policy doesn't let agents ${orList(kindsOf(v.blocked).map(kindWord))}, so this agent could do nothing. Pick an action the policy allows, or ask a company admin to change the policy.`;
}

/**
 * An agent's card on the Agents list: how the company policy limits it, from its verdict alone (CLAUDE.md §2.2, review
 * round 44). null when the policy changes nothing for it. Said of the agent, not of the reader, since a card is read by
 * people who are not its owner.
 */
export function policyCardLine(v: PolicyVerdict<{ kind: string }>): string | null {
  const blockedWords = kindsOf(v.blocked).map(kindWord);
  if (v.none) return blockedWords.length ? `The company's agent policy doesn't let agents ${orList(blockedWords)}, so this agent does nothing when it runs.` : null;
  const parts: string[] = [];
  if (blockedWords.length) parts.push(`The company's agent policy skips its ${blockedWords.length === 1 ? "step" : "steps"} to ${andList(blockedWords)}.`);
  if (v.companyWait) parts.push(`The company's agent policy makes it wait for its owner's approval before it acts, because it would ${andList(kindsOf(v.waiting).map(kindWord))}.`);
  return parts.length ? parts.join(" ") : null;
}

/** Saving an agent the policy limits: saved, and told how (null when the policy changes nothing for it). */
export function policySaveNotice(v: PolicyVerdict<{ kind: string }>): string | null {
  const parts: string[] = [];
  if (v.blocked.length) parts.push(`Your company's agent policy doesn't let agents ${orList(kindsOf(v.blocked).map(kindWord))}, so ${v.blocked.length === 1 ? "that step is" : "those steps are"} skipped each time it runs.`);
  if (v.companyWait) parts.push(`Your company's agent policy makes agents that ${orList(kindsOf(v.waiting).map(kindWord))} wait for your approval before they act.`);
  return parts.length ? parts.join(" ") : null;
}
