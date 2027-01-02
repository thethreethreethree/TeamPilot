import "server-only";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getScheduleSettings } from "@/lib/schedule/settings";
import { loadDealCalls } from "../revenue/dealCalls";
import { writeDealBrief, type BriefRun } from "../revenue/dealBriefRun";
import { reviewPlaybook } from "../revenue/playbookReview";
import { fillAiFields } from "../revenue/aiFieldsRun";
import { REVIEW_CALLS, REVIEW_LINES } from "../revenue/playbook";
import { basisKey } from "../revenue/dealBrief";
import { hiddenFrom } from "../hidePhrases";
import { askCoach } from "../askCoach";
import { dealCallJustErased } from "../revenue/dealEraseWait";
import { isCallErasedRefusal } from "@/lib/coach/erasedRefusal";
import { webhooksConfigured } from "../webhooks";
import { optedOutContacts } from "./optOut";
import { CATEGORY_WORD, REASON_WORD, categoryValue, type CategoryReason, type DealCategory } from "../revenue/dealCategory";
import { agentPolicyVerdict, blockedDetail, POLICY_NONE, POLICY_UNREAD, readAgentPolicy } from "./agentPolicy";
import { CALL_OUTCOME_KEYS } from "./agentSchema";

/**
 * Agents (Engage plan E5, 0379; Gong M27 F27.3–F27.6). One trigger — a deal reaching a stage (by status, by stage name,
 * or both) — and up to five actions in order: write the deal brief, notify the deal's rep or the owner, add a to-do on
 * the deal, send an 'agent.ran' webhook. An agent acts on a deal only if its owner could see it (rss_agent_can_see),
 * and reads only the calls its owner may hear (hidden calls are left out for them). Every run is recorded.
 */
export type Trigger =
  | { kind: "deal_stage"; status?: "open" | "won" | "lost"; label?: string }
  | { kind: "tracker_heard"; tracker_id: string }
  // 0382: an open deal's expected close date is `days` away (run by the nightly job, once per deal and close date).
  | { kind: "close_date_near"; days: number }
  // 0389 (E8): dealRisk raises gone_quiet on an open deal (nightly, once per deal per quiet spell).
  | { kind: "deal_gone_quiet" }
  // 0390 (E11): an open deal's next call is booked for the company's tomorrow (nightly, once per deal and date).
  | { kind: "next_call_tomorrow" }
  // 0392 (E12): a call is added to a deal (right after the link; once per agent, deal and call).
  | { kind: "call_linked" }
  // 0486 (C-AI-59): a deal is added (right after it is created; once per agent and deal).
  | { kind: "deal_created" }
  // 0606 (C-ENG-04): the buyer opened collateral sent from the deal (once per agent and link).
  | { kind: "collateral_opened" }
  // C-AI-60 (2027-01-02): an open deal turns at risk — dealRisk's level, the board's verdict (nightly, once per spell).
  | { kind: "deal_at_risk" }
  // C-AI-60 accounts (0628): an account turns Disengaging (activity.ts, nightly, once per quiet spell), on one deal of it.
  | { kind: "account_disengaging" }
  // 0505 (C-CI-85): a manager's comment on one of the deal's calls carries this #tag (no "#", lower case).
  | { kind: "comment_tagged"; tag: string }
  // 0469 (C-AI-19): a contact joins a deal, optionally only with one role (once per agent, deal and contact).
  | { kind: "contact_added"; role?: ContactRole }
  // 0469 (C-AI-19): the deal's amount or close date changes (each change). 0550: or one of the company's own deal fields
  // (0470), by its stable id — field "custom" with field_id.
  | { kind: "field_changed"; field: "amount" | "close_date" | "custom"; field_id?: string }
  // 0472 (C-ENG-04): a call ends with one of these outcomes (an Engage dial's or a recorded call's).
  | { kind: "call_outcome"; outcomes: string[] };
/**
 * 0469 (C-AI-18): conditions any trigger may carry — the deal must meet them when the trigger fires, or the agent does
 * nothing (and uses up no once-only fire, so a later fire can still act).
 */
export type When = { min_amount?: number; reps?: string[]; stages?: string[]; /** 0552 (C-AI-18): "all" (default) or "any". */ match?: "all" | "any" };
export type TriggerWithWhen = Trigger & { when?: When };
// "playbook" (0392, E12; Gong F27.10): run the AI Deal Reviewer over the deal's calls the owner may hear.
export type Action = { kind: "brief" } | { kind: "notify"; to: "rep" | "owner" } | { kind: "todo"; title: string; due_days?: number } | { kind: "webhook" } | { kind: "playbook" } | { kind: "fields" } | { kind: "add_to_flow"; flow_id: string; role?: ContactRole }
  // 0469 (C-AI-20): put the deal in a forecast category, with a reason from the fixed list (dealCategory.ts).
  | { kind: "set_category"; category: DealCategory; reason: CategoryReason }
  // 0507 (C-AI-24): run an on-demand agent over the deal's calls; its answer becomes a deal note.
  | { kind: "on_demand"; agent_id: string };

/**
 * Whether a deal meets an agent's conditions (0469). Pure. No conditions → met. min_amount: the deal's amount is at least
 * this (a deal with no amount doesn't meet it — an unknown amount isn't "at least"). reps: the deal's rep is one of them.
 * Returns the first condition not met, in words, for a test run to show.
 */
export function unmetCondition(when: When | undefined, deal: { amount: number | null; rep_id: string; stage_label?: string | null; stage_met?: boolean | null }): string | null {
  if (!when) return null;
  // Each condition given, with why the deal misses it (null when met), in a fixed order.
  const checks: Array<string | null> = [];
  if (when.min_amount !== undefined) {
    checks.push(
      deal.amount === null || !(deal.amount >= when.min_amount)
        ? deal.amount === null ? `the deal has no amount (needs at least ${when.min_amount})` : `the deal's amount is under ${when.min_amount}`
        : null,
    );
  }
  if (when.reps?.length) checks.push(when.reps.includes(deal.rep_id) ? null : "the deal's rep isn't one the agent is limited to");
  // 0506 (C-DEAL-57): stages — the deal's stage now, by name, ignoring case and surrounding spaces. No stage doesn't meet it.
  if (when.stages?.length) {
    const norm = (x: string | null | undefined) => (x ?? "").trim().toLowerCase();
    // stage_met (review 2026-12-20): the same STAGE by rss_stage_key, as the trigger matches since 0450, so renaming a stage
    // doesn't quietly switch the condition off. Without it (a failed read), the names are compared as before.
    const met = typeof deal.stage_met === "boolean" ? deal.stage_met && !!deal.stage_label : when.stages.some((s) => norm(s) === norm(deal.stage_label) && norm(s) !== "");
    checks.push(met ? null : deal.stage_label ? `the deal is at ${deal.stage_label}, not ${when.stages.join(" or ")}` : `the deal has no stage (needs ${when.stages.join(" or ")})`);
  }
  if (checks.length === 0) return null;
  // 0552 (C-AI-18): "any" — one condition met is enough; when none is, every miss is said.
  if (when.match === "any") return checks.some((c) => c === null) ? null : `none of its conditions holds: ${checks.join("; ")}`;
  return checks.find((c) => c !== null) ?? null;
}
export type ContactRole = "decision_maker" | "champion" | "user";
export const ROLE_WORD: Record<ContactRole, string> = { decision_maker: "decision maker", champion: "champion", user: "user" };
/**
 * Whether an agent's owner may use a flow (0432): a live flow of the company that is a company flow or the owner's own —
 * the same rule as 0377's engage_flows_select, which the agents route relies on at save. One copy, used at run time.
 */
export function canUseFlow(flow: { company_id: string; owner_id: string; is_company: boolean; retired_at: string | null } | null, a: { company_id: string; owner_id: string }): boolean {
  return !!flow && flow.company_id === a.company_id && flow.retired_at === null && (flow.is_company || flow.owner_id === a.owner_id);
}
export type StageEvent = { companyId: string; prospectId: string; status: string; label: string | null; fireKey?: string };

/**
 * Once-only claim for an event trigger (agent_fires, 0383): true when this run took the key, false when another run of the
 * same change already did (23505). Any other failure throws, and runAgent records it rather than acting unclaimed.
 */
function fireClaim(admin: SupabaseClient, agentId: string, companyId: string, fireKey: string) {
  return async () => {
    const { error } = await admin.from("agent_fires").insert({ agent_id: agentId, fire_key: fireKey, company_id: companyId });
    if (!error) return true;
    if (error.code !== "23505") throw new Error(`claim failed: ${error.message}`);
    return false;
  };
}

/**
 * The fire key of a stage or field change (review 2026-12-20): the change from one recorded state to the next. Two saves
 * of the same change racing (a double click, two tabs, a retry) both read the same state before, so they share the key
 * and only one runs the agents; reaching the same stage again later starts from a different state, so it fires again.
 */
export const changeFireKey = (prospectId: string, what: string, from: string | number | null, to: string) =>
  `change:${prospectId}:${what}:${from ?? "none"}:${to}`.slice(0, 200);

/** Whether a stage change fires the trigger: every part the trigger names must match (stage names ignore case). Pure. */
export function triggerMatches(t: Trigger, e: { status: string; label: string | null }, refs?: { trigger: string | null; event: string | null }): boolean {
  if (t.kind !== "deal_stage") return false;

  if (!t.status && !t.label) return false;
  if (t.status && t.status !== e.status) return false;
  if (t.label) {
    // 0450: the same STAGE, not the same spelling — the trigger's stage as named when the agent was saved, the deal's as
    // now (rss_stage_key, both from the database), so a renamed stage still fires its agents. Without both keys (a
    // failed read), the names are compared, as before 0450.
    if (refs?.trigger && refs.event) return refs.trigger === refs.event;
    if ((e.label ?? "").trim().toLowerCase() !== t.label.trim().toLowerCase()) return false;
  }
  return true;
}

/** Whether a stage save is a change (status, or stage name ignoring case and spaces); no earlier stage counts as one. Pure. */
export function stageChanged(before: { status: string; stage_label: string | null } | null, next: { status: string; label: string | null }): boolean {
  if (!before) return true;
  const norm = (x: string | null) => (x ?? "").trim().toLowerCase();
  return before.status !== next.status || norm(before.stage_label) !== norm(next.label);
}

/** needs_approval (0508, C-AI-26): a run waits for the owner's approval instead of acting. */
export type AgentRow = { id: string; company_id: string; owner_id: string; name: string; trigger: TriggerWithWhen; actions: Action[]; needs_approval?: boolean };
/** 0508: what a run of an agent that needs approval records instead of acting; also the run the owner decides on. */
export const WAITING = "Waiting for approval";
/** `basis` (fields and playbook): what the AI read — the list's or playbook's id and the calls' versions (C-AI-27). */
// `ref` (C-PLAT-07): the to-do or deal brief this action made, so its measure can follow what people did with it.
type ActionResult = { kind: Action["kind"]; ok: boolean; detail: string; basis?: string; ref?: string };

/**
 * C-AI-27 — an agent's incremental run: has THIS agent already read exactly these calls on this deal against this field
 * list or playbook (its own run log, agent_runs.results)? Then the AI isn't asked again. A failed lookup says no: the
 * run reads, as before.
 */
async function readBefore(admin: SupabaseClient, a: AgentRow, dealId: string, kind: "fields" | "playbook" | "on_demand", basis: string): Promise<boolean> {
  const { data, error } = await admin.from("agent_runs").select("id").eq("company_id", a.company_id).eq("agent_id", a.id).eq("prospect_id", dealId).eq("test", false)
    // A JSON string, not an array: supabase-js joins an array into a Postgres array literal ("{a,b}"), which a jsonb
    // column refuses — every lookup failed and every run read again (review 2026-12-13).
    .contains("results", JSON.stringify([{ kind, ok: true, basis }])).limit(1);
  if (error) console.error(`[agents] incremental lookup failed agent=${a.id}: ${error.message}`);
  return !error && (data?.length ?? 0) > 0;
}
/** 0507: an on-demand agent run reads the deal's newest calls, as many as the Ask box asks at once. */
export const ON_DEMAND_CALLS = 10;
/** The note an on-demand run leaves: the agent's name, then its answer without line numbers (a note can't open a line). */
export function onDemandNote(name: string, answer: string): string {
  const text = `${name}: ${answer.replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, "").trim()}`;
  return text.length > 2000 ? `${text.slice(0, 1999)}…` : text;
}
const ON_DEMAND_JUST_ERASED = "A call of this deal was erased in the last 15 minutes; no note was kept.";
const UNCHANGED = "Nothing new on the deal's calls since this agent last read them; the AI wasn't asked again.";

/**
 * Every enabled agent of the company, paged (review 2026-12-14): `.limit(100)` with no order dropped an arbitrary set of
 * agents past 100 on every event trigger, silently, and which ones could change between requests. Same { data, error }
 * shape the callers already check.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function enabledAgents(admin: SupabaseClient, companyId: string, cols: string): Promise<{ data: any[] | null; error: Error | null }> {
  return fetchAllPagedResult((f, t) => admin.from("agents").select(cols).eq("company_id", companyId).eq("enabled", true).is("retired_at", null).order("created_at").order("id").range(f, t), { label: "agents" });
}

/** How many of one trigger's agents run at the same time (review round 54). */
export const AGENTS_AT_ONCE = 5;
/**
 * What one trigger's agents share while they run side by side (review round 54): the deal brief being written for a set
 * of calls, so two agents that both brief the deal ask the AI once, as they did when the second found the first's brief.
 */
export type TriggerShared = { briefs: Map<string, Promise<BriefRun>> };
/**
 * Agents whose result depends on the one before: the category (the newest category event wins), and AI fields and the
 * playbook, which skip filing a read the same as the one standing, a check that needs the earlier agent's row written
 * first; side by side both filed the same suggestion (cross-exam round 56).
 */
const IN_ORDER: ReadonlySet<Action["kind"]> = new Set(["set_category", "fields", "playbook"]);
const runsInOrder = (a: AgentRow) => a.actions.some((x) => IN_ORDER.has(x.kind));

/**
 * Runs one trigger's agents side by side, so the trigger takes as long as its slowest agent, not all of them added up
 * (review round 54). Most triggers run in after() under a route's maxDuration; one after another, a later agent could be
 * cut off after taking its once-only claim and before its run was saved, and that fire was lost without a trace. Each
 * agent keeps its own checks, claim and record (runAgent). A run that throws is logged with the agent and the trigger and
 * never stops the others; this never throws. At most AGENTS_AT_ONCE run at once.
 *
 * Agents that put the deal in a forecast category, fill AI fields or read the playbook still run one after another, in the
 * order they were made, next to the rest (IN_ORDER says why).
 */
export async function runEach<A extends AgentRow>(trigger: string, agents: A[], run: (a: A, shared: TriggerShared) => Promise<unknown>): Promise<void> {
  const shared: TriggerShared = { briefs: new Map() };
  const safe = async (a: A) => {
    try {
      await run(a, shared);
    } catch (err) {
      console.error(`[agents] run failed trigger=${trigger} agent=${a.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const ordered = agents.filter(runsInOrder);
  const tasks: Array<() => Promise<void>> = agents.filter((a) => !runsInOrder(a)).map((a) => () => safe(a));
  if (ordered.length) {
    tasks.unshift(async () => {
      for (const a of ordered) await safe(a);
    });
  }
  let next = 0;
  const worker = async () => {
    for (let task = tasks[next++]; task; task = tasks[next++]) await task();
  };
  await Promise.allSettled(Array.from({ length: Math.min(AGENTS_AT_ONCE, tasks.length) }, worker));
}

/** Run every enabled agent whose trigger this stage change fires. Never throws: a failure is recorded on the run. */
export async function runAgentsForStage(admin: SupabaseClient, e: StageEvent): Promise<void> {
  const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval, trigger_stage_ref");
  if (error) {
    console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
    return;
  }
  const rows = (agents ?? []) as Array<AgentRow & { trigger_stage_ref?: string | null }>;
  // The deal's stage key, read once, only when some agent names a stage (0450).
  let eventRef: string | null = null;
  if (e.label && rows.some((a) => a.trigger.kind === "deal_stage" && a.trigger.label)) {
    const { data: k, error: kErr } = await admin.rpc("rss_stage_key", { p_company: e.companyId, p_label: e.label, p_at: new Date().toISOString() });
    if (kErr) console.error(`[agents] stage key read failed company=${e.companyId}: ${kErr.message} — comparing stage names`);
    else eventRef = typeof k === "string" ? k : null;
  }
  const matched = rows.filter((a) => triggerMatches(a.trigger, e, { trigger: a.trigger_stage_ref ?? null, event: eventRef }));
  await runEach("deal_stage", matched, (a, shared) => runAgent(admin, a, e.prospectId, false, e.fireKey ? { fireKey: e.fireKey, claim: fireClaim(admin, a.id, e.companyId, e.fireKey), shared } : { shared }));
}

/**
 * 0380: a tracker first heard on a call — run the agents watching that tracker, on the deal the call belongs to (a call
 * on no deal fires nothing). `trackerIds` are the trackers heard for the first time on this call (any transcript
 * version), so a rescan never fires twice. Never throws.
 */
export async function runAgentsForTrackers(admin: SupabaseClient, e: { companyId: string; sessionId: string; trackerIds: string[] }): Promise<void> {
  if (!e.trackerIds.length) return;
  const { data: link, error: lErr } = await admin.from("remote_prospect_calls").select("prospect_id").eq("company_id", e.companyId).eq("session_id", e.sessionId).maybeSingle();
  if (lErr || !link) return;
  const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
  if (error) {
    console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
    return;
  }
  const watching = ((agents ?? []) as AgentRow[]).filter((a) => a.trigger.kind === "tracker_heard" && e.trackerIds.includes(a.trigger.tracker_id));
  if (!watching.length) return;
  // Once per call and tracker (0381's unique index is the backstop for two scans racing): a rescan of the same version
  // finds no earlier version's hit, so firstHeard alone would fire again.
  const { data: done, error: rErr } = await admin.from("agent_runs").select("agent_id, tracker_id").eq("company_id", e.companyId).eq("session_id", e.sessionId).eq("test", false).limit(1000);
  if (rErr) {
    console.error(`[agents] runs read failed session=${e.sessionId}: ${rErr.message}`);
    return;
  }
  const fired = new Set(((done ?? []) as Array<{ agent_id: string; tracker_id: string | null }>).map((r) => `${r.agent_id}:${r.tracker_id}`));
  const tracker = (a: AgentRow) => (a.trigger as { tracker_id: string }).tracker_id;
  await runEach("tracker_heard", watching.filter((a) => !fired.has(`${a.id}:${tracker(a)}`)), async (a, shared) => {
    // A call hidden from the agent's owner never fires their agent (the owner couldn't hear it; 0337's rule).
    let hidden: Set<string>;
    try {
      hidden = await hiddenFrom(admin, [e.sessionId], a.owner_id);
    } catch {
      console.error(`[agents] hidden check failed session=${e.sessionId} agent=${a.id}`);
      return;
    }
    if (hidden.has(e.sessionId)) return;
    await runAgent(admin, a, String(link.prospect_id), false, { sessionId: e.sessionId, trackerId: tracker(a), shared });
  });
}

/**
 * What the tracker scanners call after storing hits: agents for the trackers heard for the first time on this call.
 * NEVER throws — an agent problem must not fail the scan that stored the hits (logged instead).
 */
export async function fireTrackerAgents(admin: SupabaseClient, e: { companyId: string; sessionId: string; version: number; heard: string[] }): Promise<void> {
  try {
    const first = await firstHeard(admin, e.companyId, e.sessionId, e.version, e.heard);
    await runAgentsForTrackers(admin, { companyId: e.companyId, sessionId: e.sessionId, trackerIds: first });
  } catch (err) {
    console.error(`[agents] tracker trigger failed session=${e.sessionId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The trackers in `heard` that this call had no hit for in any earlier transcript version: heard for the first time. */
export async function firstHeard(admin: SupabaseClient, companyId: string, sessionId: string, version: number, heard: string[]): Promise<string[]> {
  const ids = [...new Set(heard)];
  if (!ids.length) return [];
  const { data, error } = await admin.from("tracker_hits").select("tracker_id").eq("company_id", companyId).eq("session_id", sessionId).lt("transcript_version", version).in("tracker_id", ids).limit(1000);
  // On a failed read no tracker counts as first heard, so no agent runs twice; said in the log, not silent.
  if (error) {
    console.error(`[agents] first-heard read failed session=${sessionId}: ${error.message}`);
    return [];
  }
  const before = new Set(((data ?? []) as Array<{ tracker_id: string }>).map((r) => String(r.tracker_id)));
  return ids.filter((id) => !before.has(id));
}

/**
 * The fire key of a call-linked run (0392): the deal and the call — ONCE per link (review 2026-11-28: a key with the
 * transcript version re-ran every action, notifications and to-dos included, on each trim, relabel or reprocess). A
 * call linked before its transcript simply doesn't claim until there is one (runAgentsForCallLinked waits).
 */
export const callLinkedFireKey = (prospectId: string, sessionId: string) => `call:${prospectId}:${sessionId}`;

/**
 * A call's current transcript version, 0 when it has none yet (or it can't be read: then nothing fires, logged). The
 * segments carry no company column; the call reaches here only through a link read pinned to the company.
 */
export async function transcriptVersion(admin: SupabaseClient, sessionId: string): Promise<number> {
  const { data, error } = await admin.from("coaching_transcript_segments_current").select("version").eq("session_id", sessionId).limit(1);
  if (error) {
    console.error(`[agents] transcript version read failed session=${sessionId}: ${error.message}`);
    return 0;
  }
  const v = Number(((data ?? []) as Array<{ version: number }>)[0]?.version ?? 0);
  return Number.isFinite(v) ? v : 0;
}

/**
 * 0392 (E12): a call was just linked to a deal — run the agents whose trigger is "a call is added to a deal". Once per
 * agent, deal and call: the claim (agent_fires, 0383) is taken right before acting. A call hidden from the agent's owner
 * never fires it (0337's rule, as the tracker trigger). Never throws: the link has already been saved.
 */
export async function runAgentsForCallLinked(admin: SupabaseClient, e: { companyId: string; prospectId: string; sessionId: string; version?: number }): Promise<void> {
  try {
    // No transcript yet: nothing to read; the agents run when it lands (fireCallLinkedOnTranscript).
    const version = e.version ?? (await transcriptVersion(admin, e.sessionId));
    if (version < 1) return;
    const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
    if (error) {
      console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
      return;
    }
    const watching = ((agents ?? []) as AgentRow[]).filter((a) => a.trigger.kind === "call_linked");
    await runEach("call_linked", watching, async (a, shared) => {
      let hidden: Set<string>;
      try {
        hidden = await hiddenFrom(admin, [e.sessionId], a.owner_id);
      } catch {
        console.error(`[agents] hidden check failed session=${e.sessionId} agent=${a.id}`);
        return;
      }
      if (hidden.has(e.sessionId)) return;
      const fireKey = callLinkedFireKey(e.prospectId, e.sessionId);
      const claim = async () => {
        const { error: cErr } = await admin.from("agent_fires").insert({ agent_id: a.id, fire_key: fireKey, company_id: e.companyId });
        if (!cErr) return true;
        if (cErr.code !== "23505") throw new Error(`claim failed: ${cErr.message}`);
        return false;
      };
      await runAgent(admin, a, e.prospectId, false, { sessionId: e.sessionId, fireKey, claim, shared });
    });
  } catch (err) {
    console.error(`[agents] call-linked trigger failed session=${e.sessionId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * A call's transcript just landed (generateSessionArtifacts): if the call is on a deal and its call-added agents
 * haven't run for it yet (linked before the transcript existed), run them now. A reprocess of a call they already ran
 * on finds the claim taken and does nothing. Never throws: processing has already finished.
 *
 * Then the deal's "A deal turns at risk" agents are checked (C-AI-60, 2027-01-02): the call's analysis can change the
 * deal's warnings (the customer cooled on it, contact dates), which the night run alone saw a day late. Same rule, limits
 * and fire key as the night run and a deal edit (runAtRiskAgentsNow), so the three act once between them; a reprocess
 * checks again, and a claim already taken acts on nothing.
 */
export async function fireCallLinkedOnTranscript(client: SupabaseClient | null, e: { companyId: string; sessionId: string }): Promise<void> {
  try {
    // Resolved inside the try: a missing service key must not throw into the processing path (as scanCallForHidePhrases).
    const admin = client ?? createAdminClient();
    const { data: link, error } = await admin.from("remote_prospect_calls").select("prospect_id").eq("company_id", e.companyId).eq("session_id", e.sessionId).maybeSingle();
    if (error || !link) return;
    const version = await transcriptVersion(admin, e.sessionId);
    if (version < 1) return;
    await runAgentsForCallLinked(admin, { companyId: e.companyId, prospectId: String(link.prospect_id), sessionId: e.sessionId, version });
    // Loaded here: revenue/daily.ts imports this module, so a static import would make a cycle.
    const { runAtRiskAgentsNow } = await import("../revenue/daily");
    await runAtRiskAgentsNow(admin, { companyId: e.companyId, prospectId: String(link.prospect_id) });
  } catch (err) {
    console.error(`[agents] transcript call-linked trigger failed session=${e.sessionId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The once-per-deal fire key of a deal-created run (0486). */
export const dealCreatedFireKey = (prospectId: string) => `created:${prospectId}`;

/**
 * 0486 (C-AI-59, Gong's "Accelerate pipeline agent"): a deal was just added — run the agents whose trigger is "a new deal
 * is added", so a new lead gets its follow-up without anyone remembering to set it. Once per agent and deal (the claim,
 * agent_fires 0383, taken right before acting); conditions apply as on every trigger. Never throws: the deal is saved.
 */
export async function runAgentsForDealCreated(admin: SupabaseClient, e: { companyId: string; prospectId: string }): Promise<void> {
  try {
    const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
    if (error) {
      console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
      return;
    }
    const watching = ((agents ?? []) as AgentRow[]).filter((a) => a.trigger.kind === "deal_created");
    await runEach("deal_created", watching, (a, shared) => {
      const fireKey = dealCreatedFireKey(e.prospectId);
      const claim = async () => {
        const { error: cErr } = await admin.from("agent_fires").insert({ agent_id: a.id, fire_key: fireKey, company_id: e.companyId });
        if (!cErr) return true;
        if (cErr.code !== "23505") throw new Error(`claim failed: ${cErr.message}`);
        return false;
      };
      return runAgent(admin, a, e.prospectId, false, { fireKey, claim, shared });
    });
  } catch (err) {
    console.error(`[agents] deal-created trigger failed deal=${e.prospectId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The once-per-link fire key of a collateral-opened run (0606): the link. */
export const collateralOpenFireKey = (linkId: string) => `open:${linkId}`;

/**
 * 0606 (C-ENG-04, Gong's follow-up on engagement): Continue was pressed on a collateral link's page (0603) and that press
 * counted an open. The open route calls this only then (0607, cross-exam round 53): a press by someone signed in to the
 * sending company, or past the hour's cap, counts none and never fires it, even on a link opened days before. Runs the
 * agents whose trigger is collateral_opened on the link's deal, once per agent and link (the claim, agent_fires), so a
 * later open never acts twice; conditions apply as on every trigger. Anyone holding the link can press it, so a run that
 * stops before its claim (the owner can't see the deal, a failed read) is logged, not added to the agent's run history
 * each press (quietBeforeClaim). Looks the link up with the service client by its token, and acts in the link's company
 * only. Never throws: the buyer is already on their way.
 */
export async function fireCollateralOpened(client: SupabaseClient | null, token: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return;
  try {
    const admin = client ?? createAdminClient();
    const { data: link, error } = await admin.from("collateral_links").select("id, company_id, prospect_id").eq("token", token).maybeSingle();
    if (error) {
      console.error(`[agents] collateral link read failed: ${error.message}`);
      return;
    }
    if (!link) return;
    const companyId = String(link.company_id);
    const { data: agents, error: aErr } = await enabledAgents(admin, companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
    if (aErr) {
      console.error(`[agents] read failed company=${companyId}: ${aErr.message}`);
      return;
    }
    const watching = ((agents ?? []) as AgentRow[]).filter((a) => a.trigger.kind === "collateral_opened");
    if (!watching.length) return;
    const fireKey = collateralOpenFireKey(String(link.id));
    await runEach("collateral_opened", watching, (a, shared) => {
      const claim = async () => {
        const { error: cErr } = await admin.from("agent_fires").insert({ agent_id: a.id, fire_key: fireKey, company_id: companyId });
        if (!cErr) return true;
        if (cErr.code !== "23505") throw new Error(`claim failed: ${cErr.message}`);
        return false;
      };
      return runAgent(admin, a, String(link.prospect_id), false, { fireKey, claim, quietBeforeClaim: true, shared });
    });
  } catch (err) {
    console.error(`[agents] collateral-opened trigger failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The once-per-comment fire key of a comment-tagged run (0505): the comment and the tag. */
export const commentTagFireKey = (commentId: string, tag: string) => `tag:${commentId}:${tag}`;

/**
 * 0505 (C-CI-85, Gong's "#SupportTicket creates a ticket"): a manager saved a comment, visible to everyone, on a call —
 * run the agents whose trigger is that comment's #tag, when the call is on a deal. Once per agent, comment and tag (the
 * claim, agent_fires 0383, taken right before acting); conditions apply as on every trigger; a call hidden from the
 * agent's owner never fires their agent (0337, as tracker_heard). Never throws: the comment is saved.
 */
export async function runAgentsForCommentTagged(admin: SupabaseClient, e: { companyId: string; sessionId: string; commentId: string; tags: string[] }): Promise<void> {
  if (!e.tags.length) return;
  try {
    const { data: link, error: lErr } = await admin.from("remote_prospect_calls").select("prospect_id").eq("company_id", e.companyId).eq("session_id", e.sessionId).maybeSingle();
    if (lErr) {
      console.error(`[agents] deal link read failed session=${e.sessionId}: ${lErr.message}`);
      return;
    }
    if (!link) return;
    const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
    if (error) {
      console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
      return;
    }
    const watching = ((agents ?? []) as AgentRow[]).filter((a) => a.trigger.kind === "comment_tagged" && e.tags.includes(a.trigger.tag));
    await runEach("comment_tagged", watching, async (a, shared) => {
      let hidden: Set<string>;
      try {
        hidden = await hiddenFrom(admin, [e.sessionId], a.owner_id);
      } catch {
        console.error(`[agents] hidden check failed session=${e.sessionId} agent=${a.id}`);
        return;
      }
      if (hidden.has(e.sessionId)) return;
      const fireKey = commentTagFireKey(e.commentId, (a.trigger as { tag: string }).tag);
      const claim = async () => {
        const { error: cErr } = await admin.from("agent_fires").insert({ agent_id: a.id, fire_key: fireKey, company_id: e.companyId });
        if (!cErr) return true;
        if (cErr.code !== "23505") throw new Error(`claim failed: ${cErr.message}`);
        return false;
      };
      await runAgent(admin, a, String(link.prospect_id), false, { fireKey, claim, sessionId: e.sessionId, shared });
    });
  } catch (err) {
    console.error(`[agents] comment-tag trigger failed comment=${e.commentId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The once-per-link fire key of a contact-added run (0469): the deal and the contact. */
export const contactAddedFireKey = (prospectId: string, contactId: string) => `contact:${prospectId}:${contactId}`;

/** Whether a contact joining with `role` fires the trigger (0469). Pure. A removal is never a joining. */
export function contactTriggerMatches(t: Trigger, role: string): boolean {
  return t.kind === "contact_added" && role !== "removed" && (!t.role || t.role === role);
}

/**
 * 0469 (C-AI-19): a contact was just put on a deal — run the agents whose trigger is "a contact joins a deal" (with that
 * role, when the trigger names one). Once per agent, deal and contact: the claim (agent_fires, 0383) is taken right before
 * acting, so a role change or a re-add never fires again. Never throws: the contact has already been saved.
 */
export async function runAgentsForContactAdded(admin: SupabaseClient, e: { companyId: string; prospectId: string; contactId: string; role: string }): Promise<void> {
  try {
    const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
    if (error) {
      console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
      return;
    }
    const watching = ((agents ?? []) as AgentRow[]).filter((a) => contactTriggerMatches(a.trigger, e.role));
    await runEach("contact_added", watching, (a, shared) => {
      const fireKey = contactAddedFireKey(e.prospectId, e.contactId);
      const claim = async () => {
        const { error: cErr } = await admin.from("agent_fires").insert({ agent_id: a.id, fire_key: fireKey, company_id: e.companyId });
        if (!cErr) return true;
        if (cErr.code !== "23505") throw new Error(`claim failed: ${cErr.message}`);
        return false;
      };
      return runAgent(admin, a, e.prospectId, false, { fireKey, claim, shared });
    });
  } catch (err) {
    console.error(`[agents] contact-added trigger failed deal=${e.prospectId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * 0469: whether a save really changed the amount or close date — the value the deal had (the view's column: numeric for
 * amount, which can arrive as a string; the date text for close_date) against the one just saved. A first value counts.
 */
export function fieldChanged(field: "amount" | "close_date", was: unknown, now: unknown): boolean {
  if (field === "amount") {
    const w = was === null || was === undefined || was === "" ? null : Number(was);
    const n = now === null || now === undefined ? null : Number(now);
    return w !== n;
  }
  const w = was === null || was === undefined ? null : String(was).slice(0, 10);
  const n = now === null || now === undefined ? null : String(now).slice(0, 10);
  return w !== n;
}
/**
 * 0469 (C-AI-19): the deal's amount or close date just changed (the route compares before and after; saving the same
 * value isn't a change). Every change fires; each run is recorded. Never throws: the change has already been saved.
 */
/** Which field changed: the deal's amount or close date, or one of the company's own fields by its id (0550). */
export type FieldChange = { field: "amount" | "close_date" } | { field: "custom"; fieldId: string };

/** Whether a field_changed trigger is for this change: the same field, and for a company field the same id. */
export function fieldTriggerMatches(t: Trigger, c: FieldChange): boolean {
  if (t.kind !== "field_changed" || t.field !== c.field) return false;
  return c.field !== "custom" || (typeof t.field_id === "string" && t.field_id === c.fieldId);
}

export async function runAgentsForFieldChanged(admin: SupabaseClient, e: { companyId: string; prospectId: string; fireKey?: string } & FieldChange): Promise<void> {
  try {
    const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
    if (error) {
      console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
      return;
    }
    const watching = ((agents ?? []) as AgentRow[]).filter((a) => fieldTriggerMatches(a.trigger, e));
    await runEach("field_changed", watching, (a, shared) => runAgent(admin, a, e.prospectId, false, e.fireKey ? { fireKey: e.fireKey, claim: fireClaim(admin, a.id, e.companyId, e.fireKey), shared } : { shared }));
  } catch (err) {
    console.error(`[agents] field-changed trigger failed deal=${e.prospectId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * 0472: the once-only fire key of a call-outcome run. An Engage dial is one activity row (its outcome is set once); a
 * recorded call's outcome can be changed, so its key carries the outcome — each different outcome fires once, re-saving
 * the same one never does.
 */
export const outcomeFireKey = (on: { activityId: string } | { sessionId: string; outcome: string }) =>
  "activityId" in on ? `outcome:a:${on.activityId}` : `outcome:s:${on.sessionId}:${on.outcome}`;

/**
 * One conversation can be logged twice — an Engage dial's outcome AND the outcome on the recording of that same call —
 * and nothing links the two (residual call-outcome-double-fire, 2026-12-13). So a call-outcome agent also claims this
 * key: once per agent, deal, outcome and the company's local day. A different outcome, deal or day fires again; the
 * same outcome on the same deal the same day is one action, however many places it was logged.
 */
export const outcomeDayKey = (prospectId: string, outcome: string, day: string) => `outcome:d:${prospectId}:${outcome}:${day}`;

/** The day `days` after `today` (both YYYY-MM-DD), for an agent to-do's due date. Pure. */
export const todoDueDay = (today: string, days: number): string =>
  new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The calendar day (YYYY-MM-DD) of `at` in `timeZone`. Pure. */
export function localDay(at: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return new Date(at).toISOString().slice(0, 10);
  }
}

/** Whether a call ending with `outcome` fires the trigger (0472). Pure. */
export function outcomeTriggerMatches(t: Trigger, outcome: string): boolean {
  return t.kind === "call_outcome" && Array.isArray(t.outcomes) && t.outcomes.includes(outcome);
}

/**
 * 0472 (C-ENG-04): a call on a deal just ended with an outcome — an Engage dial logged with one, or a recorded call's
 * outcome saved — so run the agents whose trigger names that outcome. Once per agent and fire key (agent_fires, 0383),
 * claimed right before acting. A recorded call hidden from the agent's owner never fires it (0337's rule, as the
 * call-added trigger). Never throws: the outcome has already been saved.
 */
export async function runAgentsForCallOutcome(admin: SupabaseClient, e: { companyId: string; prospectId: string; outcome: string; fireKey: string; sessionId?: string; at?: number }): Promise<void> {
  try {
    // The day in the company's zone, read once and only when an agent matches (getScheduleSettings never throws; it
    // falls back to its default zone).
    // The promise is kept, not the key: the agents run side by side (review round 54), and all wait on one read.
    let dayKey: Promise<string> | null = null;
    const theDayKey = () => (dayKey ??= (async () => outcomeDayKey(e.prospectId, e.outcome, localDay(e.at ?? Date.now(), (await getScheduleSettings(admin, e.companyId)).timezone)))());
    const { data: agents, error } = await enabledAgents(admin, e.companyId, "id, company_id, owner_id, name, trigger, actions, needs_approval");
    if (error) {
      console.error(`[agents] read failed company=${e.companyId}: ${error.message}`);
      return;
    }
    const watching = ((agents ?? []) as AgentRow[]).filter((a) => outcomeTriggerMatches(a.trigger, e.outcome));
    await runEach("call_outcome", watching, async (a, shared) => {
      if (e.sessionId) {
        let hidden: Set<string>;
        try {
          hidden = await hiddenFrom(admin, [e.sessionId], a.owner_id);
        } catch {
          console.error(`[agents] hidden check failed session=${e.sessionId} agent=${a.id}`);
          return;
        }
        if (hidden.has(e.sessionId)) return;
      }
      // This source's own key (a re-save never fires twice) and the deal-outcome-day key (the same call logged in two
      // places fires once), in ONE insert (supervisor round 80): both are taken or neither is. Two inserts left this
      // source's key taken when the second failed for a moment, and the retry found it taken, so the action was lost.
      // Lost to a key already taken (round 81, supervisor and cross-exam): this source's own key is then kept by itself,
      // as before the single insert, so the call moved to another deal still never fires a second time (agent_fires has
      // rules, so no ON CONFLICT). Either key taken already means another run acted; this one doesn't.
      const claim = async () => {
        const row = (fire_key: string) => ({ agent_id: a.id, fire_key, company_id: e.companyId });
        const { error: cErr } = await admin.from("agent_fires").insert([row(e.fireKey), row(await theDayKey())]);
        if (!cErr) return true;
        if (cErr.code !== "23505") throw new Error(`claim failed: ${cErr.message}`);
        const { error: oErr } = await admin.from("agent_fires").insert(row(e.fireKey));
        if (oErr && oErr.code !== "23505") console.error(`[agents] source key not kept agent=${a.id} key=${e.fireKey}: ${oErr.message}`);
        return false;
      };
      await runAgent(admin, a, e.prospectId, false, { ...(e.sessionId ? { sessionId: e.sessionId } : {}), fireKey: e.fireKey, claim, shared });
    });
  } catch (err) {
    console.error(`[agents] call-outcome trigger failed deal=${e.prospectId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * 0472: a recorded call's outcome was just saved — if the call is on a deal, run the call-outcome agents for it. Looks the
 * link up with the service client, pinned to the company. Never throws: the outcome has already been saved.
 */
export async function fireRecordedCallOutcome(client: SupabaseClient | null, e: { companyId: string; sessionId: string; outcome: string }): Promise<void> {
  try {
    const admin = client ?? createAdminClient();
    const { data: link, error } = await admin.from("remote_prospect_calls").select("prospect_id").eq("company_id", e.companyId).eq("session_id", e.sessionId).maybeSingle();
    if (error || !link) return;
    // The day of the CALL, not of saving its outcome (review 2026-12-13): an outcome saved after midnight on a call
    // from the evening is still that evening's call. Its END, as an Engage dial is logged as it ends — a call from
    // 23:58 to 00:05 is one day on both paths (second review). No end → its start; neither → now.
    const { data: call, error: cErr } = await admin.from("coaching_sessions").select("started_at, ended_at").eq("company_id", e.companyId).eq("id", e.sessionId).maybeSingle();
    // A failed read must not fall back to "now" (review 2026-12-14): the day is half the once-per-call key, so an evening
    // call saved after midnight would fire its outcome agents twice. Skip and say so.
    if (cErr) {
      console.error(`[agents] recorded-outcome call read failed session=${e.sessionId}: ${cErr.message}`);
      return;
    }
    const when = call?.ended_at ?? call?.started_at;
    const started = when ? Date.parse(String(when)) : NaN;
    await runAgentsForCallOutcome(admin, { companyId: e.companyId, prospectId: String(link.prospect_id), outcome: e.outcome, sessionId: e.sessionId, fireKey: outcomeFireKey({ sessionId: e.sessionId, outcome: e.outcome }), ...(Number.isFinite(started) ? { at: started } : {}) });
  } catch (err) {
    console.error(`[agents] recorded-outcome trigger failed session=${e.sessionId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * C-ENG-04 (Gong builder 4): a call was just put on a deal (linked, or a deal made from it). A rep often saves the call's
 * outcome first and puts it on the deal after, and then the outcome agents never ran: fireRecordedCallOutcome found no
 * deal when the outcome was saved. So linking runs them for the outcome the call already has — through the same path and
 * the same once-only key (outcome:s:<call>:<outcome>), so an outcome saved after the link, or a call moved to another
 * deal, never fires it a second time. Never throws: the link has already been saved.
 */
export async function fireCallOutcomeOnLink(client: SupabaseClient | null, e: { companyId: string; sessionId: string }): Promise<void> {
  try {
    const admin = client ?? createAdminClient();
    const { data: call, error } = await admin.from("coaching_sessions").select("outcome").eq("company_id", e.companyId).eq("id", e.sessionId).maybeSingle();
    if (error) {
      console.error(`[agents] linked-call outcome read failed session=${e.sessionId}: ${error.message}`);
      return;
    }
    const outcome = typeof call?.outcome === "string" ? call.outcome : null;
    if (!outcome || !(CALL_OUTCOME_KEYS as readonly string[]).includes(outcome)) return;
    await fireRecordedCallOutcome(admin, { companyId: e.companyId, sessionId: e.sessionId, outcome });
  } catch (err) {
    console.error(`[agents] linked-call outcome trigger failed session=${e.sessionId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Run one agent on one deal (test = say what would happen, without doing it). Returns the recorded result.
 *
 * `on.claim` (0383, the nightly job's date triggers): called once the deal is read and the owner may see it, right before
 * any action. It returns false when another run already claimed this fire — then nothing is done or recorded. A failure
 * before the claim (a read) is recorded WITHOUT the fire key, so it doesn't use up the fire and the next night retries.
 */
/** What an action would do, in words — a test run, and a run waiting for its owner's approval (0508). */
export function wouldDo(act: Action): string {
  return act.kind === "brief" ? "Would write the deal brief." : act.kind === "notify" ? `Would notify the ${act.to === "rep" ? "deal's rep" : "agent's owner"}.` : act.kind === "todo" ? `Would add the to-do “${act.title}”.` : act.kind === "playbook" ? "Would read the playbook from the deal's calls." : act.kind === "fields" ? "Would fill the AI fields from the deal's calls." : act.kind === "add_to_flow" ? `Would add the deal's ${act.role ? `${ROLE_WORD[act.role]} ` : ""}contacts to the flow.` : act.kind === "set_category" ? `Would put the deal in ${CATEGORY_WORD[act.category]} (${REASON_WORD[act.reason].toLowerCase()}).` : act.kind === "on_demand" ? "Would run the on-demand agent over the deal's calls and keep its answer as a note." : "Would send an agent.ran webhook.";
}

/**
 * Whether the deal's stage now is one of the stages an agent's condition names, by stage identity (rss_stage_key, 0446):
 * the condition's names as written when the agent was saved (agents are never edited, 0379), the deal's as now. Null
 * when a read fails, so the caller compares names as before (review 2026-12-20).
 */
async function stageConditionMet(admin: SupabaseClient, a: AgentRow, stages: string[], dealStage: string): Promise<boolean | null> {
  try {
    const { data: row, error } = await admin.from("agents").select("created_at").eq("company_id", a.company_id).eq("id", a.id).maybeSingle();
    if (error || !row?.created_at) return null;
    const key = async (label: string, at: string) => {
      const { data, error: kErr } = await admin.rpc("rss_stage_key", { p_company: a.company_id, p_label: label, p_at: at });
      if (kErr) throw new Error(kErr.message);
      return typeof data === "string" ? data : null;
    };
    const dealKey = await key(dealStage, new Date().toISOString());
    if (!dealKey) return null;
    for (const s of stages) if ((await key(s, String(row.created_at))) === dealKey) return true;
    return false;
  } catch (err) {
    console.error(`[agents] stage condition read failed agent=${a.id}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function runAgent(admin: SupabaseClient, a: AgentRow, prospectId: string, test: boolean, on?: { sessionId?: string; trackerId?: string; fireKey?: string; claim?: () => Promise<boolean>; approves?: number; quietBeforeClaim?: boolean; shared?: TriggerShared }): Promise<{ ok: boolean; skipped: string | null; results: ActionResult[]; acted?: boolean; failedBeforeActing?: true }> {
  let claimed = false;
  let recorded = false;
  // An approved run's row points at the waiting run (approves_run), which already holds the call and tracker: repeating
  // them clashed with 0381's once-per-call index, so the approved run acted but was never recorded (review 2026-12-20).
  // approves_run marks an approval used — only once this run WON its claim (approveRun's claim, review 2026-12-14): a run
  // that stopped at a read never acted, so its approval stays usable ("Run it now"), and a second run can't act twice.
  const record = async (ok: boolean, skipped: string | null, results: ActionResult[]) => {
    // A trigger anyone can set off (a collateral link's page, 0606) keeps a stop before its claim out of the run history,
    // which would otherwise gain a row each press; it is logged instead (cross-exam round 53).
    if (on?.quietBeforeClaim && !claimed && !test) {
      console.error(`[agents] stopped before acting agent=${a.id} deal=${prospectId}: ${skipped ?? "no reason"}`);
      return { ok, skipped, results, acted: false };
    }
    const { error } = await admin.from("agent_runs").insert({ agent_id: a.id, company_id: a.company_id, prospect_id: prospectId, test, ok, skipped, results, session_id: on?.approves ? null : (on?.sessionId ?? null), tracker_id: on?.approves ? null : (on?.trackerId ?? null), ...(on?.fireKey && claimed ? { fire_key: on.fireKey } : {}), ...(on?.approves && claimed ? { approves_run: on.approves } : {}) });
    if (error) console.error(`[agents] run not recorded agent=${a.id}: ${error.message}`);
    recorded = !error;
    return { ok, skipped, results, acted: claimed };
  };
  const { data: deal, error: dErr } = await admin.from("remote_prospects_current").select("id, name, rep_id, status, stage_label, amount").eq("company_id", a.company_id).eq("id", prospectId).maybeSingle();
  // failedBeforeActing (cross-exam round 56): a read or claim that failed, so nothing acted and the fire may still be due.
  // The nightly run retries the company on it; it used to be marked done and the fire lost once its date had passed.
  const unread = async (why: string) => ({ ...(await record(false, why, [])), failedBeforeActing: true as const });
  if (dErr) return unread("Couldn't read the deal.");
  if (!deal) return record(false, "The deal isn't in this company.", []);
  const { data: canSee, error: sErr } = await admin.rpc("rss_agent_can_see", { p_owner: a.owner_id, p_rep: deal.rep_id });
  if (sErr) return unread("Couldn't check who the agent acts for.");
  if (canSee !== true) return record(false, "The agent's owner can't see this deal, so it didn't act.", []);
  // C-PLAT-03: the company's agent policy, read before any claim, so a failed read uses up no fire and nothing
  // acts without knowing what the admin decided. Everything below branches on this one verdict (CLAUDE.md §2.2).
  const policy = await readAgentPolicy(admin, a.company_id);
  if (policy === "failed") return unread(POLICY_UNREAD);
  const verdict = agentPolicyVerdict(policy, a);
  const isBlocked = (act: Action) => verdict.blocked.includes(act);
  const refused = (act: Action): ActionResult => ({ kind: act.kind, ok: false, detail: blockedDetail(act.kind) });
  // 0469: the agent's conditions, BEFORE any claim — an unmet condition uses up no once-only fire. A real run that
  // doesn't meet them records nothing (a nightly trigger would otherwise log the same "not met" every night); a test says why.
  const stageMet = a.trigger.when?.stages?.length && deal.stage_label ? await stageConditionMet(admin, a, a.trigger.when.stages, deal.stage_label) : null;
  const unmet = unmetCondition(a.trigger.when, { amount: deal.amount === null || deal.amount === undefined ? null : Number(deal.amount), rep_id: String(deal.rep_id), stage_label: deal.stage_label ?? null, stage_met: stageMet });
  // An approved run whose deal no longer meets the conditions is recorded (the owner asked for it), never silent.
  if (unmet) {
    if (test) return record(true, `Conditions not met: ${unmet}.`, []);
    if (!on?.approves) return { ok: true, skipped: `Conditions not met: ${unmet}.`, results: [], acted: false };
    // An approved run that finds its conditions gone is a final answer: it takes the approval (claim) and says so.
    if (on.claim) {
      try {
        if (!(await on.claim())) return { ok: false, skipped: "Already done by another run.", results: [], acted: false };
      } catch (err) {
        console.error(`[agents] claim failed agent=${a.id}: ${err instanceof Error ? err.message : String(err)}`);
        return unread("Couldn't claim this run, so it didn't act.");
      }
      claimed = true;
    }
    const out = await record(false, `Conditions not met: ${unmet}.`, []);
    return { ...out, acted: false };
  }
  if (on?.claim && !test) {
    // A claim that fails (not "already taken") is recorded on this agent and stops only it (review 2026-11-28).
    let won: boolean;
    try {
      won = await on.claim();
    } catch (err) {
      console.error(`[agents] claim failed agent=${a.id}: ${err instanceof Error ? err.message : String(err)}`);
      return unread("Couldn't claim this run, so it didn't act.");
    }
    if (!won) return { ok: true, skipped: "Already done by another run.", results: [], acted: false };
    claimed = true;
  }
  // C-PLAT-03: the policy refuses every action — nothing to run, said once with each step's reason. A real run has
  // claimed its fire (the policy was in force for this event); an approval is used up the same way.
  if (verdict.none) return record(false, POLICY_NONE, a.actions.map(refused));
  // 0508 (C-AI-26): an agent that needs approval acts on nothing here. Its run says what it would do, and its owner is
  // told; approving runs it then (approveRun), once. C-PLAT-03: the company's policy can make it wait too (verdict.wait).
  if (verdict.wait && !test && !on?.approves) {
    // The waiting run first, then the notice: the owner is never sent to approve a run that wasn't saved (review 2026-12-14).
    const waiting = a.actions.map((act) => (isBlocked(act) ? refused(act) : { kind: act.kind, ok: true, detail: wouldDo(act) }));
    let out = await record(true, WAITING, waiting);
    // The fire is already claimed and claims can't be released (0383), so a lost waiting run would never come back:
    // try once more, then say so loudly (review 2026-12-14).
    if (!recorded && claimed) out = await record(true, WAITING, waiting);
    if (!recorded) {
      if (claimed) console.error(`[agents] ALERT approval run lost agent=${a.id} deal=${deal.id} fire=${on?.fireKey ?? "-"}: the claim is taken and no waiting run was saved`);
      return { ...out, acted: false };
    }
    const { error: nErr } = await admin.from("manager_notifications").insert({
      company_id: a.company_id, recipient_id: a.owner_id, agent_id: deal.rep_id, session_id: null, type: "agent_ran",
      payload: { agent_name: a.name, deal_id: deal.id, stage: deal.stage_label, status: deal.status, waiting: true },
    });
    if (nErr) console.error(`[agents] approval notice failed agent=${a.id}: ${nErr.message}`);
    // It claimed its fire but did nothing yet: the nightly count of agents that acted doesn't include it.
    return { ...out, acted: false };
  }
  const results: ActionResult[] = [];
  for (const act of a.actions) {
    // C-PLAT-03: a step the policy refuses is never run, test or real; it is recorded as not done, in words.
    if (isBlocked(act)) {
      results.push(refused(act));
      continue;
    }
    if (test) {
      const waits = verdict.waiting.includes(act);
      results.push({ kind: act.kind, ok: true, detail: waits ? `${wouldDo(act)} It would wait for the owner's approval first (your company's agent policy).` : wouldDo(act) });
      continue;
    }
    try {
      results.push(await doAction(admin, a, deal as { id: string; name: string | null; rep_id: string; status: string; stage_label: string | null }, act, on?.shared));
    } catch (err) {
      console.error(`[agents] action ${act.kind} failed agent=${a.id}: ${err instanceof Error ? err.message : String(err)}`);
      results.push({ kind: act.kind, ok: false, detail: "Failed." });
    }
  }
  return record(results.every((r) => r.ok), null, results);
}

async function doAction(admin: SupabaseClient, a: AgentRow, deal: { id: string; name: string | null; rep_id: string; status: string; stage_label: string | null }, act: Action, shared?: TriggerShared): Promise<ActionResult> {
  if (act.kind === "set_category") {
    // An event on the deal's own log (§3.1), by the agent's owner — the deal panel's write, with the same fixed lists.
    // The deal's category now is its newest category event (categories are events, not a column on the deal).
    const { data: last, error: lErr } = await admin.from("remote_prospect_events").select("value").eq("company_id", a.company_id).eq("prospect_id", deal.id).eq("kind", "forecast_category").order("id", { ascending: false }).limit(1).maybeSingle();
    if (lErr) return { kind: "set_category", ok: false, detail: "Couldn't read the deal's forecast category." };
    if (categoryValue(last?.value)?.category === act.category) return { kind: "set_category", ok: true, detail: `The deal was already in ${CATEGORY_WORD[act.category]}.` };
    const { error } = await admin.from("remote_prospect_events").insert({ prospect_id: deal.id, company_id: a.company_id, kind: "forecast_category", value: { category: act.category, reason: act.reason }, actor_id: a.owner_id });
    return error ? { kind: "set_category", ok: false, detail: "Couldn't change the deal's forecast category." } : { kind: "set_category", ok: true, detail: `Put the deal in ${CATEGORY_WORD[act.category]} (${REASON_WORD[act.reason].toLowerCase()}).` };
  }
  if (act.kind === "brief") {
    // Only the calls the owner may hear (a hide exempts the call's people and admins, 0337), dropped BEFORE the newest
    // are picked, so hidden calls don't take the places of ones the owner can hear (review 2026-11-28).
    const dc = await loadDealCalls(admin, deal.id, { exclude: (ids) => hiddenFrom(admin, ids, a.owner_id) });
    if (dc === "failed") return { kind: "brief", ok: false, detail: "Couldn't read the deal's calls." };
    const calls = dc.calls;
    if (!calls.length) return { kind: "brief", ok: true, detail: "No call transcripts yet; nothing to brief." };
    // Agents of one trigger run side by side (review round 54): one brief per set of calls is written; the others wait for
    // it and say it already existed, as they did when they ran after it.
    const key = `${deal.id}|${basisKey(calls)}`;
    const pending = shared?.briefs.get(key);
    const write = pending ?? writeDealBrief(admin, { companyId: a.company_id, prospectId: deal.id, actorId: a.owner_id, aiCompanyId: a.company_id, calls });
    if (!pending) shared?.briefs.set(key, write);
    const r = await write;
    if (r === "suppressed") return { kind: "brief", ok: true, detail: "The AI is off for this company; no brief written." };
    if (r === "just_erased") return { kind: "brief", ok: false, detail: "A call of this deal was erased in the last 15 minutes; no brief written." };
    if (typeof r === "string") return { kind: "brief", ok: false, detail: "The brief couldn't be written." };
    return { kind: "brief", ok: true, detail: r.stored || pending ? "The brief for these calls already existed." : "Wrote the deal brief.", ref: String(r.id) };
  }
  if (act.kind === "fields") {
    // 0471: the deal panel's run, over the calls the agent's owner may hear (their hidden calls left out first).
    const dc = await loadDealCalls(admin, deal.id, { maxCalls: REVIEW_CALLS, maxLines: REVIEW_LINES, exclude: (ids) => hiddenFrom(admin, ids, a.owner_id) });
    if (dc === "failed") return { kind: "fields", ok: false, detail: "Couldn't read the deal's calls." };
    if (!dc.calls.length) return { kind: "fields", ok: true, detail: "No call transcripts yet; nothing to read." };
    let basis = "";
    const r = await fillAiFields(admin, { companyId: a.company_id, prospectId: deal.id, actorId: a.owner_id, calls: dc.calls, unchanged: (id) => readBefore(admin, a, deal.id, "fields", (basis = `${id}|${basisKey(dc.calls)}`)) });
    if (r === "unchanged") return { kind: "fields", ok: true, detail: UNCHANGED, basis };
    if (r === "no_fields") return { kind: "fields", ok: true, detail: "The company has no AI fields yet; nothing to fill." };
    if (r === "suppressed") return { kind: "fields", ok: true, detail: "The AI is off for this company; the fields weren't filled." };
    if (r === "just_erased") return { kind: "fields", ok: false, detail: "A call of this deal was erased in the last 15 minutes; the fields weren't filled." };
    if (typeof r === "string") return { kind: "fields", ok: false, detail: "The AI fields couldn't be filled." };
    return { kind: "fields", ok: true, detail: `Filled the AI fields: answers for ${r.found} of ${r.of} field${r.of === 1 ? "" : "s"}.`, ...(basis ? { basis } : {}) };
  }
  if (act.kind === "playbook") {
    const dc = await loadDealCalls(admin, deal.id, { maxCalls: REVIEW_CALLS, maxLines: REVIEW_LINES, exclude: (ids) => hiddenFrom(admin, ids, a.owner_id) });
    if (dc === "failed") return { kind: "playbook", ok: false, detail: "Couldn't read the deal's calls." };
    const calls = dc.calls;
    if (!calls.length) return { kind: "playbook", ok: true, detail: "No call transcripts yet; nothing to read." };
    let basis = "";
    const r = await reviewPlaybook(admin, { companyId: a.company_id, prospectId: deal.id, actorId: a.owner_id, calls, unchanged: (id) => readBefore(admin, a, deal.id, "playbook", (basis = `${id}|${basisKey(calls)}`)) });
    if (r === "unchanged") return { kind: "playbook", ok: true, detail: UNCHANGED, basis };
    if (r === "no_playbook") return { kind: "playbook", ok: true, detail: "The company has no playbook yet; nothing to read." };
    if (r === "suppressed") return { kind: "playbook", ok: true, detail: "The AI is off for this company; the playbook wasn't read." };
    if (r === "just_erased") return { kind: "playbook", ok: false, detail: "A call of this deal was erased in the last 15 minutes; the playbook wasn't read." };
    if (typeof r === "string") return { kind: "playbook", ok: false, detail: "The playbook couldn't be read." };
    return { kind: "playbook", ok: true, detail: `Read the playbook: evidence for ${r.found} of ${r.of} element${r.of === 1 ? "" : "s"}.`, ...(basis ? { basis } : {}) };
  }
  if (act.kind === "on_demand") {
    // 0507 (C-AI-24): the on-demand agent's saved instruction over the newest calls its owner may hear (hidden ones left
    // out first), as the deal's Ask box runs it; the answer is kept as a note on the deal, written as the agent's owner,
    // so erasure reaches it like any note. The same calls aren't asked again by this agent (its run log).
    const { data: od, error: oErr } = await admin.from("on_demand_agents").select("id, name, instruction, reference_name, reference_text").eq("company_id", a.company_id).eq("id", act.agent_id).is("retired_at", null).maybeSingle();
    if (oErr) return { kind: "on_demand", ok: false, detail: "Couldn't open the on-demand agent." };
    if (!od) return { kind: "on_demand", ok: false, detail: "That on-demand agent was retired; nothing was asked." };
    const dc = await loadDealCalls(admin, deal.id, { maxCalls: ON_DEMAND_CALLS, exclude: (ids) => hiddenFrom(admin, ids, a.owner_id) });
    if (dc === "failed") return { kind: "on_demand", ok: false, detail: "Couldn't read the deal's calls." };
    if (!dc.calls.length) return { kind: "on_demand", ok: true, detail: "No call transcripts yet; nothing to ask." };
    const basis = `${od.id}|${basisKey(dc.calls)}`;
    if (await readBefore(admin, a, deal.id, "on_demand", basis)) return { kind: "on_demand", ok: true, detail: UNCHANGED, basis };
    // Its answer is a note on the deal, written from the calls' words: checked against a recent erasure before the AI is
    // paid for, as the brief, fields and reviewer are, and refused by the database (0620) if one lands meanwhile
    // (cross-exam round 73).
    const justErased = await dealCallJustErased(admin, deal.id);
    if (justErased === null) return { kind: "on_demand", ok: false, detail: "Couldn't check the deal's calls; nothing was asked." };
    if (justErased) return { kind: "on_demand", ok: false, detail: ON_DEMAND_JUST_ERASED };
    const r = await askCoach({
      db: admin, companyId: a.company_id, userId: a.owner_id, sessionIds: dc.calls.map((c) => c.sessionId), question: String(od.instruction), chatId: null, save: false,
      ...(od.reference_name && od.reference_text ? { reference: { name: String(od.reference_name), text: String(od.reference_text) } } : {}),
    });
    if (!r.ok) return { kind: "on_demand", ok: false, detail: `“${od.name}” couldn't answer.` };
    if (r.suppressed || !r.answer) return { kind: "on_demand", ok: true, detail: "The AI is off for this company; nothing was asked." };
    const { error: nErr } = await admin.from("subject_notes").insert({ company_id: a.company_id, subject: "deal", subject_id: deal.id, action: "write", body: onDemandNote(String(od.name), r.answer), actor_id: a.owner_id });
    if (nErr && isCallErasedRefusal(nErr)) return { kind: "on_demand", ok: false, detail: ON_DEMAND_JUST_ERASED };
    if (nErr) return { kind: "on_demand", ok: false, detail: `“${od.name}” answered, but the note couldn't be saved.` };
    return { kind: "on_demand", ok: true, detail: `Ran “${od.name}” and kept its answer as a note on the deal.`, basis };
  }
  if (act.kind === "notify") {
    const to = act.to === "rep" ? deal.rep_id : a.owner_id;
    if (act.to === "rep") {
      const active = await repActive(admin, a.company_id, String(deal.rep_id));
      if (active !== true) return { kind: "notify", ok: false, detail: active === "failed" ? "Couldn't check the deal's rep; nobody was notified." : REP_GONE };
    }
    const { error } = await admin.from("manager_notifications").insert({
      company_id: a.company_id, recipient_id: to, agent_id: deal.rep_id, session_id: null, type: "agent_ran",
      // No deal name (0381): a customer's name erasure can't reach in a payload; the id opens the deal.
      payload: { agent_name: a.name, deal_id: deal.id, stage: deal.stage_label, status: deal.status },
    });
    return error ? { kind: "notify", ok: false, detail: "Couldn't send the notification." } : { kind: "notify", ok: true, detail: `Notified the ${act.to === "rep" ? "deal's rep" : "owner"}.` };
  }
  if (act.kind === "add_to_flow") return addToFlow(admin, a, deal, act);
  if (act.kind === "todo") {
    // Due N days from the COMPANY's today, not the UTC date (2026-12-15): the nightly run lands in a US evening, where
    // the UTC date is already tomorrow, so "due in 1 day" read as two. A failed read logs and keeps the UTC day.
    let due: string | null = null;
    // 0 is "due today" (review 2026-12-20): a falsy check gave it no due date at all.
    if (typeof act.due_days === "number") {
      const { data: co, error: tzErr } = await admin.from("companies").select("timezone").eq("id", a.company_id).maybeSingle();
      if (tzErr) console.error(`[engage-agent] timezone read failed company=${a.company_id}: ${tzErr.message}`);
      const today = localDay(Date.now(), (co as { timezone?: string | null } | null)?.timezone || "UTC");
      due = todoDueDay(today, act.due_days);
    }
    const { data: rep, error: rErr } = await admin.from("profiles").select("full_name, status").eq("company_id", a.company_id).eq("id", deal.rep_id).maybeSingle();
    if (rErr) return { kind: "todo", ok: false, detail: "Couldn't check the deal's rep; no to-do was added." };
    if (!rep || (rep as { status?: string | null }).status === "removed") return { kind: "todo", ok: false, detail: REP_GONE };
    const { data: task, error } = await admin.from("tasks").insert({
      company_id: a.company_id, title: act.title.slice(0, 200),
      description: `Added by the agent “${a.name}” for ${deal.name ?? "a deal"}.\nDeal: /dashboard/remote-sales/pipeline?p=${deal.id}`,
      status: "To Do", priority: "Medium", due_date: due, assignee: (rep?.full_name as string | null) ?? null, assignee_user_id: deal.rep_id,
    }).select("id").single();
    if (error || !task) return { kind: "todo", ok: false, detail: "Couldn't add the to-do." };
    const { error: lErr } = await admin.from("remote_prospect_tasks").insert({ prospect_id: deal.id, task_id: task.id, company_id: a.company_id, created_by: a.owner_id });
    return lErr ? { kind: "todo", ok: false, detail: "The task was made but couldn't be put on the deal." } : { kind: "todo", ok: true, detail: `Added the to-do “${act.title}”.`, ref: String(task.id) };
  }
  const { data: eps, error: eErr } = await admin.from("webhook_endpoints").select("id").eq("company_id", a.company_id).eq("active", true).contains("events", ["agent.ran"]);
  if (eErr) return { kind: "webhook", ok: false, detail: "Couldn't read the webhooks." };
  const rows = ((eps ?? []) as Array<{ id: string }>).map((ep) => ({ company_id: a.company_id, endpoint_id: ep.id, event: "agent.ran", payload: { agent: { id: a.id, name: a.name }, deal: { id: deal.id, status: deal.status, stage: deal.stage_label } } }));
  if (!rows.length) return { kind: "webhook", ok: true, detail: "No webhook listens for agent.ran." };
  const { error } = await admin.from("webhook_deliveries").insert(rows);
  if (error) return { kind: "webhook", ok: false, detail: "Couldn't queue the webhook." };
  const queued = `Queued ${rows.length} webhook${rows.length === 1 ? "" : "s"}`;
  // Fail loud (§1.5.3): without the signing secret the sender sends nothing, so the run says so rather than "queued".
  return webhooksConfigured()
    ? { kind: "webhook", ok: true, detail: `${queued}.` }
    : { kind: "webhook", ok: false, detail: `${queued}, but webhook sending isn't switched on on this server yet (RSS_WEBHOOK_SIGNING_SECRET), so nothing is sent.` };
}

const REP_GONE = "The deal's rep is no longer on the team; move the deal to act for it.";

/** Whether the deal's rep is an active member (removed members keep their deals until moved, 0528). */
async function repActive(admin: SupabaseClient, companyId: string, repId: string): Promise<boolean | "failed"> {
  const { data, error } = await admin.from("profiles").select("status").eq("company_id", companyId).eq("id", repId).maybeSingle();
  if (error) return "failed";
  return !!data && (data as { status?: string | null }).status !== "removed";
}

/**
 * add_to_flow (0432, F27.4): enrol the deal's current contacts — or only those with the action's role — in the flow, as
 * the deal's rep. Nobody who asked not to be contacted (optOut.ts, the enrol route's rule); someone already in the flow
 * is counted, not an error. A failed read enrols nobody and says so. Steps are tasks for the rep: nothing is sent.
 */
async function addToFlow(admin: SupabaseClient, a: AgentRow, deal: { id: string; rep_id: string }, act: Extract<Action, { kind: "add_to_flow" }>): Promise<ActionResult> {
  const fail = (detail: string): ActionResult => ({ kind: "add_to_flow", ok: false, detail });
  // Flow steps become the rep's tasks: never enrol under someone no longer on the team (review 2026-12-14).
  const active = await repActive(admin, a.company_id, String(deal.rep_id));
  if (active === "failed") return fail("Couldn't check the deal's rep; nobody was added.");
  if (!active) return fail(REP_GONE);
  const { data: flow, error: fErr } = await admin.from("engage_flows").select("id, name, company_id, owner_id, is_company, retired_at").eq("company_id", a.company_id).eq("id", act.flow_id).maybeSingle();
  if (fErr) return fail("Couldn't read the flow; nobody was added.");
  if (!canUseFlow(flow as Parameters<typeof canUseFlow>[0], a)) return fail("The flow is retired or isn't one the agent's owner can use; nobody was added.");
  // Every person on the deal, paged (review 2026-12-20): a .limit(50) with no order enrolled an arbitrary 50 and said ok.
  const { data: links, error: lErr } = await fetchAllPagedResult<{ contact_id: string; role: string }>(
    (f, t) => admin.from("deal_contacts_current").select("contact_id, role").eq("company_id", a.company_id).eq("prospect_id", deal.id).neq("role", "removed").order("contact_id").range(f, t),
    { label: "add-to-flow deal contacts", maxRows: 5_000 },
  );
  if (lErr) return fail("Couldn't read the deal's contacts; nobody was added.");
  const ids = [...new Set(((links ?? []) as Array<{ contact_id: string; role: string }>).filter((l) => !act.role || l.role === act.role).map((l) => String(l.contact_id)))];
  const who = act.role ? `${ROLE_WORD[act.role]} ` : "";
  if (!ids.length) return { kind: "add_to_flow", ok: true, detail: `No ${who}contacts on the deal; nobody was added.` };
  const out = await optedOutContacts(admin, a.company_id, ids);
  if (out === "failed") return fail("Couldn't check who asked not to be contacted; nobody was added.");
  let added = 0, already = 0, failed = 0;
  for (const contactId of ids.filter((id) => !out.has(id))) {
    const { error } = await admin.from("engage_enrolments").insert({ company_id: a.company_id, flow_id: act.flow_id, prospect_id: deal.id, contact_id: contactId, rep_id: deal.rep_id, created_by: a.owner_id });
    if (!error) added++;
    else if (error.code === "23505") already++;
    else failed++;
  }
  const name = String((flow as { name: string }).name);
  const parts = [`Added ${added} ${who}contact${added === 1 ? "" : "s"} to “${name}”`];
  if (already) parts.push(`${already} already in it`);
  if (out.size) parts.push(`${out.size} asked not to be contacted`);
  if (failed) parts.push(`${failed} couldn't be added`);
  return { kind: "add_to_flow", ok: failed === 0, detail: `${parts.join("; ")}.` };
}

/**
 * 0508 (C-AI-26): run a waiting run's actions after its owner approved it (their decision is recorded first, through
 * their own client, which only the owner of a waiting run may write — so this runs once per run). Read with the service
 * role; the agent's own checks (can see, conditions) run again on the deal as it is now. Returns the new run.
 */
export async function approveRun(admin: SupabaseClient, companyId: string, runId: number): Promise<{ ok: boolean; skipped: string | null; results: ActionResult[] } | "not_found" | "failed"> {
  const { data: run, error } = await admin.from("agent_runs").select("id, agent_id, prospect_id, session_id, tracker_id, skipped, test").eq("company_id", companyId).eq("id", runId).maybeSingle();
  if (error) return "failed";
  if (!run || run.test || run.skipped !== WAITING || !run.prospect_id) return "not_found";
  const { data: a, error: aErr } = await admin.from("agents").select("id, company_id, owner_id, name, trigger, actions, needs_approval, enabled").eq("company_id", companyId).eq("id", run.agent_id).is("retired_at", null).maybeSingle();
  if (aErr) return "failed";
  if (!a) return "not_found";
  // A turned-off agent doesn't act, approved or not (review 2026-12-20): a manager switches one off to stop it. The
  // approval is kept, so turning it back on and using Run it now carries it out.
  if (a.enabled === false) return { ok: false, skipped: "This agent is turned off, so the approved run didn't act. Turn it back on, then use Run it now.", results: [] };
  // The approval is claimed in agent_fires (0383's claim table) after the deal is read and before any action, so a
  // double click or a second tab runs it once; the loser acts on nothing (review 2026-12-14).
  let lost = false;
  const claim = async () => {
    const { error: cErr } = await admin.from("agent_fires").insert({ agent_id: a.id, fire_key: `approve:${run.id}`, company_id: companyId });
    if (!cErr) return true;
    if (cErr.code !== "23505") throw new Error(`claim failed: ${cErr.message}`);
    lost = true;
    return false;
  };
  const r = await runAgent(admin, a as AgentRow, String(run.prospect_id), false, { approves: Number(run.id), sessionId: run.session_id ?? undefined, trackerId: run.tracker_id ?? undefined, claim });
  return lost ? { ok: false, skipped: APPROVAL_TAKEN, results: [] } : r;
}

/** An approval a run already took — it is running, ran, or stopped part-way; it is never run twice. */
export const APPROVAL_TAKEN = "This approval was already taken by a run (it may still be running, or it stopped part-way), so it didn't run again. Refresh in a minute to see what it did.";
