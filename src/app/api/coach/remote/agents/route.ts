import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ActionZ, TriggerZ } from "@/lib/coach/remote/engage/agentSchema";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { approveRun, canUseFlow, runAgent, WAITING, type Action, type Trigger } from "@/lib/coach/remote/engage/agents";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { agentPolicyVerdict, policySaveNotice, policySaveRefusal, readAgentPolicy } from "@/lib/coach/remote/engage/agentPolicy";
import { readUnfinishedRuns, type Unfinished } from "@/lib/coach/remote/engage/unfinishedRuns";

export const maxDuration = 90;

/**
 * /api/coach/remote/agents — agents (Engage plan E5, 0379; Gong M27). Admins and Sales Coach managers (0379's policies).
 *   GET → { agents, runs, unfinished } — live agents, their latest runs, and runs that started and saved no result
 *   (unfinished, review round 55: null when that couldn't be read).
 *   POST { name, trigger, actions } → a new agent (checked by the database's rss_valid_agent).
 *   POST { id, enabled } → on or off · POST { retire: id } → retired for good.
 *   POST { test: id, prospectId } → what it would do on that deal, recorded as a test run (nothing is changed).
 *   0508 (C-AI-26): POST { name, …, needs_approval: true } → its runs wait for the owner's approval instead of acting.
 *   POST { decide: runId, decision: "approve" | "decline" } → the owner's decision on a waiting run, recorded through
 *   their own client (only the agent's owner, only a waiting run, only once); approving then runs its actions.
 *   C-PLAT-03: a new agent is checked against the company's agent policy. One whose every action the policy
 *   refuses is not saved (400, in words); one the policy limits is saved and the answer carries `notice` saying how.
 */
const Body = z.union([
  z.object({ name: z.string().trim().min(1).max(80), trigger: TriggerZ, actions: z.array(ActionZ).min(1).max(5), needs_approval: z.boolean().optional() }),
  z.object({ id: z.string().uuid(), enabled: z.boolean() }),
  z.object({ retire: z.string().uuid() }),
  z.object({ test: z.string().uuid(), prospectId: z.string().uuid() }),
  z.object({ decide: z.number().int().positive(), decision: z.enum(["approve", "decline"]) }),
]);

/** The finished runs each agent's card shows (agentRunsShown in RemoteEngage). */
const RUNS_SHOWN = 5;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "agents-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const RUN_COLS = "id, agent_id, prospect_id, test, ok, skipped, results, created_at, approves_run";
  type Run = { id: number; agent_id: string; skipped: string | null; approves_run: number | null };
  const [agents, runs, waitingAll] = await Promise.all([
    // Every live agent (review 2026-12-20): the newest 100 only, and an older agent kept firing (enabledAgents reads them
    // all) where no manager could see it, turn it off or retire it.
    fetchAllPagedResult<{ id: string }>((from, to) => db.from("agents").select("id, name, owner_id, trigger, actions, enabled, created_at, trigger_stage_label_now, when_stages_now, needs_approval").is("retired_at", null).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to), { label: "agents", maxRows: 5_000 }),
    db.from("agent_runs").select(RUN_COLS).order("id", { ascending: false }).limit(100),
    // Every waiting run, not only those among the newest 100 (review 2026-12-20): a busy agent pushed older waiting runs
    // off the list, where nobody could approve or decline them.
    fetchAllPagedResult<Run>((from, to) => db.from("agent_runs").select(RUN_COLS).eq("skipped", WAITING).eq("test", false).order("id", { ascending: false }).range(from, to), { label: "waiting runs", maxRows: 20_000 }),
  ]);
  if (agents.error || runs.error || waitingAll.error) {
    console.error(`[agents] read failed company=${ctx.companyId}: ${(agents.error ?? runs.error ?? waitingAll.error)?.message}`);
    return NextResponse.json({ error: "Couldn't load agents." }, { status: 500 });
  }
  // 0508: the decisions on the waiting runs, and the runs that carried out an approval — a failed read is said, never
  // shown as "still waiting" or "it didn't run yet".
  const waitingIds = (waitingAll.data ?? []).map((r) => String(r.id));
  const [d, approving] = await Promise.all([
    fetchAllPagedInResult<{ id: number; run_id: number; decision: string; actor_id: string; created_at: string }>(waitingIds, (chunk, from, to) => db.from("agent_run_decisions").select("id, run_id, decision, actor_id, created_at").in("run_id", chunk).order("id").range(from, to), { label: "run decisions" }),
    fetchAllPagedInResult<Run>(waitingIds, (chunk, from, to) => db.from("agent_runs").select(RUN_COLS).in("approves_run", chunk).order("id").range(from, to), { label: "approving runs" }),
  ]);
  if (d.error || approving.error) {
    console.error(`[agents] decisions read failed company=${ctx.companyId}: ${(d.error ?? approving.error)?.message}`);
    return NextResponse.json({ error: "Couldn't load agents." }, { status: 500 });
  }
  const decisions = (d.data ?? []).map(({ run_id, decision, actor_id, created_at }) => ({ run_id, decision, actor_id, created_at }));
  // Kept beside the newest 100: each waiting run still open (undecided, or approved with no run carrying it out) and the
  // runs that carried out an approval, so the list can say what each approval did.
  const decided = new Map(decisions.map((x) => [x.run_id, x.decision]));
  const carried = new Set((approving.data ?? []).map((r) => Number(r.approves_run)));
  const open = (waitingAll.data ?? []).filter((r) => !decided.has(r.id) || (decided.get(r.id) === "approve" && !carried.has(r.id)));
  const seen = new Set(((runs.data ?? []) as Run[]).map((r) => r.id));
  const extra = [...open, ...(approving.data ?? [])].filter((r) => !seen.has(r.id) && (seen.add(r.id), true));
  // A quiet agent's latest runs (review 2026-12-20): the newest 100 runs are company-wide, so busier agents pushed a quiet
  // one's runs off its card. Each agent with fewer than RUNS_SHOWN there gets its own latest RUNS_SHOWN, a few at a time.
  const perAgent = new Map<string, number>();
  for (const r of [...((runs.data ?? []) as Run[]), ...extra]) perAgent.set(String(r.agent_id), (perAgent.get(String(r.agent_id)) ?? 0) + 1);
  const quiet = (agents.data ?? []).map((a) => String(a.id)).filter((id) => (perAgent.get(id) ?? 0) < RUNS_SHOWN);
  const more: Run[] = [];
  let next = 0;
  let quietFailed: string | null = null;
  await Promise.all(
    Array.from({ length: Math.min(8, quiet.length) }, async () => {
      while (next < quiet.length && !quietFailed) {
        const id = quiet[next++]!;
        const { data, error } = await db.from("agent_runs").select(RUN_COLS).eq("agent_id", id).order("id", { ascending: false }).limit(RUNS_SHOWN);
        if (error) quietFailed = error.message;
        else
          for (const r of (data ?? []) as Run[]) {
            if (seen.has(r.id)) continue;
            seen.add(r.id);
            more.push(r);
          }
      }
    }),
  );
  if (quietFailed) {
    console.error(`[agents] runs read failed company=${ctx.companyId}: ${quietFailed}`);
    return NextResponse.json({ error: "Couldn't load agents." }, { status: 500 });
  }
  const allRuns = [...((runs.data ?? []) as Run[]), ...extra, ...more].sort((a, b) => b.id - a.id);
  // Runs that took their claim and saved nothing (review round 55), for the agents this caller may see (the list above,
  // read through their own client), pinned to their company. Kept apart from `runs`, so nothing that counts runs counts
  // them. null when it couldn't be read: the panel says so rather than showing none.
  const ids = (agents.data ?? []).map((a) => String(a.id));
  let unfinished: Unfinished[] | "failed" = [];
  if (ids.length) {
    try {
      unfinished = await readUnfinishedRuns(createAdminClient(), ctx.companyId, ids);
    } catch (err) {
      console.error(`[agents] unfinished runs read failed company=${ctx.companyId}: ${err instanceof Error ? err.message : String(err)}`);
      unfinished = "failed";
    }
  }
  return NextResponse.json({ agents: agents.data ?? [], runs: allRuns, decisions, viewerId: ctx.userId, unfinished: unfinished === "failed" ? null : unfinished });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "agents-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  if ("name" in body) {
    if (body.trigger.kind === "tracker_heard") {
      const { data: t, error: tErr } = await db.from("keyword_trackers").select("id").eq("id", body.trigger.tracker_id).maybeSingle();
      // A failed read is not a missing row, a refusal or not-there-yet (review 2026-12-14).
      if (tErr) throw new Error(`[coach/remote/agents] read failed: ${tErr.message}`);
      if (!t) return NextResponse.json({ error: "Pick one of your company's trackers." }, { status: 400 });
    }
    // 0550 (C-AI-19): a company field the agent watches must be on the company's list now (the caller's RLS scopes it).
    if (body.trigger.kind === "field_changed" && body.trigger.field === "custom") {
      const { data: set, error: sErr } = await db.from("deal_ai_fields_current").select("fields").eq("company_id", ctx.companyId).maybeSingle();
      if (sErr) return NextResponse.json({ error: "Couldn't check your company's fields." }, { status: 500 });
      const ids = parseFieldIds((set as { fields?: unknown } | null)?.fields);
      if (!ids.includes(String(body.trigger.field_id))) return NextResponse.json({ error: "Pick one of your company's fields." }, { status: 400 });
    }
    // 0432: a flow the manager can use — the caller's RLS (0377 engage_flows_select) plus canUseFlow, the run-time rule.
    for (const act of body.actions) {
      if (act.kind !== "add_to_flow") continue;
      const { data: f, error: fErr } = await db.from("engage_flows").select("id, company_id, owner_id, is_company, retired_at").eq("id", act.flow_id).maybeSingle();
      if (fErr) return NextResponse.json({ error: "Couldn't check the flow." }, { status: 500 });
      if (!canUseFlow(f as Parameters<typeof canUseFlow>[0], { company_id: ctx.companyId, owner_id: ctx.userId })) return NextResponse.json({ error: "Pick a live flow — a company flow or one of yours." }, { status: 400 });
    }
    // C-PLAT-03: the company's agent policy, read as the caller (the company's managers may read it), and its one
    // verdict (CLAUDE.md §2.2). A failed read saves nothing: an agent the policy refuses must not be saved unseen.
    const policy = await readAgentPolicy(db, ctx.companyId);
    if (policy === "failed") return NextResponse.json({ error: "Couldn't check your company's agent policy, so the agent wasn't saved. Try again." }, { status: 500 });
    const verdict = agentPolicyVerdict(policy, { actions: body.actions, needs_approval: body.needs_approval });
    if (verdict.none) return NextResponse.json({ error: policySaveRefusal(verdict) }, { status: 400 });
    const notice = policySaveNotice(verdict);
    const { data, error } = await db.from("agents").insert({ company_id: ctx.companyId, owner_id: ctx.userId, name: body.name, trigger: body.trigger, actions: body.actions, ...(body.needs_approval ? { needs_approval: true } : {}) }).select("id").single();
    if (error || !data) {
      if (error?.code === "42501") return NextResponse.json({ error: "Only a manager or admin can make agents." }, { status: 403 });
      if (error?.code === "23514") return NextResponse.json({ error: "Give the trigger a stage or status, and each to-do a title." }, { status: 400 });
      console.error(`[agents] create failed company=${ctx.companyId}: ${error?.message}`);
      return NextResponse.json({ error: "Couldn't save the agent." }, { status: 500 });
    }
    return NextResponse.json({ id: String(data.id), ...(notice ? { notice } : {}) });
  }
  if ("enabled" in body || "retire" in body) {
    const id = "retire" in body ? body.retire : body.id;
    const patch = "retire" in body ? { retired_at: new Date().toISOString() } : { enabled: body.enabled };
    const { data, error } = await db.from("agents").update(patch).eq("id", id).is("retired_at", null).select("id");
    if (error) return NextResponse.json({ error: "Couldn't change that agent." }, { status: 500 });
    if (!data?.length) return NextResponse.json({ error: "Agent not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }
  if ("decide" in body) {
    // The decision first, through the caller's client: 0508's policy lets only the agent's owner decide, only on a waiting
    // run, and only once (unique run_id) — so a second click, or anyone else, is refused before anything runs.
    const { error } = await db.from("agent_run_decisions").insert({ company_id: ctx.companyId, run_id: body.decide, decision: body.decision, actor_id: ctx.userId });
    if (error?.code === "42501") return NextResponse.json({ error: "Only the agent's owner can decide on a waiting run." }, { status: 403 });
    if (error && error.code !== "23505") {
      console.error(`[agents] decision failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't record your decision." }, { status: 500 });
    }
    if (error) {
      // Already decided. The one case that may go on: the owner approved it before but it never ran (the agent couldn't
      // be read then) — approving again runs it, while no run records that it approved this one.
      if (body.decision !== "approve") return NextResponse.json({ error: "That run was already decided." }, { status: 409 });
      const { data: prior, error: pErr } = await db.from("agent_run_decisions").select("decision, actor_id").eq("run_id", body.decide).maybeSingle();
      if (pErr) return NextResponse.json({ error: "Couldn't check that run's decision." }, { status: 500 });
      if (!prior || prior.decision !== "approve" || prior.actor_id !== ctx.userId) return NextResponse.json({ error: "That run was already decided." }, { status: 409 });
      const { data: ran, error: rErr } = await createAdminClient().from("agent_runs").select("id").eq("company_id", ctx.companyId).eq("approves_run", body.decide).limit(1);
      if (rErr) return NextResponse.json({ error: "Couldn't check whether that run already ran." }, { status: 500 });
      if (ran?.length) return NextResponse.json({ error: "That run was already approved and ran." }, { status: 409 });
    }
    if (body.decision === "decline") return NextResponse.json({ ok: true, declined: true });
    const r = await approveRun(createAdminClient(), ctx.companyId, body.decide);
    if (r === "failed") return NextResponse.json({ error: "Approved, but the agent couldn't be read to run it. Your approval is kept — use Run it now to try again." }, { status: 500 });
    if (r === "not_found") return NextResponse.json({ error: "Approved, but the agent was retired or that run is no longer waiting, so nothing ran." }, { status: 409 });
    return NextResponse.json(r);
  }
  // A test run: the agent (read through the caller's client, so only one they may see) on one deal, changing nothing.
  const { data: a, error: aErr } = await db.from("agents").select("id, company_id, owner_id, name, trigger, actions").eq("id", body.test).is("retired_at", null).maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered Not found.
  if (aErr) throw new Error(`[coach/remote/agents] read failed: ${aErr.message}`);
  if (!a) return NextResponse.json({ error: "Agent not found." }, { status: 404 });
  // The deal is read through the caller's client too (review 2026-12-20): the test run answers with the deal's stage and
  // amount, so a manager may test only on a deal they can open themselves, not any deal the agent's owner can.
  const { data: deal, error: dErr } = await db.from("remote_prospects_current").select("id").eq("id", body.prospectId).maybeSingle();
  if (dErr) return NextResponse.json({ error: "Couldn't read that deal." }, { status: 500 });
  if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const r = await runAgent(createAdminClient(), { ...(a as { id: string; company_id: string; owner_id: string; name: string }), trigger: a.trigger as Trigger, actions: a.actions as Action[] }, body.prospectId, true);
  return NextResponse.json(r);
}

/** The ids of a company's field list (deal_ai_field_sets.fields), ignoring anything malformed. */
function parseFieldIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((f) => (f && typeof f === "object" && typeof (f as { id?: unknown }).id === "string" ? [(f as { id: string }).id] : []));
}
