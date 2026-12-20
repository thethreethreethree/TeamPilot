import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { REMOTE_RUBRIC } from "@/lib/coach/pitchScore/rubricRegistry";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { RECENT_SCORED } from "@/lib/coach/remote/repNeeds";
import { OPEN_PLANS_MAX, PLAN_GOAL_MAX, planProgress, validDueOn, type Progress } from "@/lib/coach/remote/coachingPlans";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * /api/coach/remote/coaching-plans — a manager's coaching plan for one rep (C-ENAB-40, migration 0509).
 *   GET  → { available, plans: [{ id, repId, repName, authorName, goal, elementId, elementLabel, dueOn, createdAt, endedAt, progress }] }
 *          Read through the CALLER's client, so 0509's policy decides: a rep gets their own plans; a manager the plans
 *          of every rep their reporting tree holds. progress (open plans and the newest ended ones with a rubric item)
 *          is the rep's scored calls on that item before vs since the plan started (coachingPlans.planProgress), also
 *          read as the caller — a failed read is a 500, never "no change".
 *   POST { repId, goal, elementId?, dueOn } (managers) → a plan; the rep must be in the manager's tree (null → 503),
 *          active and in the company; at most OPEN_PLANS_MAX open plans per rep. The rep is told on their bell (0510).
 *   POST { end: planId } (managers) → ends it, once. The plan is read as the caller first, so only a manager who may
 *          see it ends it. Ending records no verdict: the calls say whether it worked.
 * Writes use the service role after these checks (0509 has no client write policy). Company-pinned.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const NOT_READY = "Coaching plans are not available on this account yet.";
/** Ended plans shown, newest first; every open plan is always shown (review 2026-12-20). */
const SHOWN = 200;
/** Plans whose calls are read for progress: every open one, then the newest ended, up to this many. */
const PROGRESS_MAX = 30;
const ITEMS = REMOTE_RUBRIC.elementsById;
/** The goal on the rep's bell notice is cut to this many characters (0510). */
const NOTICE_GOAL = 120;

type Plan = { id: string; rep_id: string; author_id: string; goal: string; element_id: string | null; due_on: string; created_at: string };
type Db = ReturnType<typeof callerScopedDb> & object;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-coaching-plans", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = (callerScopedDb(req) ?? (await createClient())) as Db;
  // Every plan, paged (review 2026-12-20): the newest 200 company-wide let an open plan fall off the list unannounced
  // once a company had more. Every open plan is shown; ended ones newest first up to SHOWN, and the rest are counted.
  const { data, error } = await fetchAllPagedResult<Plan>(
    (from, to) => db.from("coaching_plans").select("id, rep_id, author_id, goal, element_id, due_on, created_at").eq("company_id", ctx.companyId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to),
    { label: "coaching plans", maxRows: 20_000 },
  );
  if (error) {
    if (MISSING.has(String((error as { code?: string }).code))) return NextResponse.json({ available: false, reason: NOT_READY });
    console.error(`[coaching-plans] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load coaching plans." }, { status: 500 });
  }
  const all = data ?? [];
  if (all.length === 0) return NextResponse.json({ available: true, plans: [], olderEnded: 0 });
  // Ends and names in chunks: a few hundred ids in one request pass the ~390-id URL limit measured on production.
  const { data: ends, error: eErr } = await fetchAllPagedInResult<{ plan_id: string; created_at: string }>(
    all.map((p) => p.id),
    (chunk, from, to) => db.from("coaching_plan_ends").select("id, plan_id, created_at").eq("company_id", ctx.companyId).in("plan_id", chunk).order("id").range(from, to),
    { label: "coaching plan ends" },
  );
  if (eErr) {
    console.error(`[coaching-plans] ends read failed company=${ctx.companyId}: ${eErr.message}`);
    return NextResponse.json({ error: "Couldn't load coaching plans." }, { status: 500 });
  }
  const endedAt = new Map((ends ?? []).map((e) => [String(e.plan_id), String(e.created_at)]));
  const ended = all.filter((p) => endedAt.has(p.id));
  const shownEnded = new Set(ended.slice(0, SHOWN).map((p) => p.id));
  const plans = all.filter((p) => !endedAt.has(p.id) || shownEnded.has(p.id));
  const olderEnded = ended.length - shownEnded.size;
  // Names only, pinned to the company: the people on plans the caller may already read.
  const ids = [...new Set(plans.flatMap((p) => [p.rep_id, p.author_id]))];
  const { data: people, error: pErr } = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(
    ids,
    (chunk, from, to) => createAdminClient().from("profiles").select("id, full_name").eq("company_id", ctx.companyId).in("id", chunk).order("id").range(from, to),
    { label: "coaching plan names" },
  );
  if (pErr) {
    console.error(`[coaching-plans] names read failed company=${ctx.companyId}: ${pErr.message}`);
    return NextResponse.json({ error: "Couldn't load coaching plans." }, { status: 500 });
  }
  const name = new Map(((people ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name]));
  const measured = [...plans.filter((p) => p.element_id && !endedAt.has(p.id)), ...plans.filter((p) => p.element_id && endedAt.has(p.id))].slice(0, PROGRESS_MAX);
  let progress: Map<string, Progress>;
  try {
    progress = new Map(await Promise.all(measured.map(async (p) => [p.id, await readProgress(db, p, endedAt.get(p.id) ?? null)] as const)));
  } catch (e) {
    console.error(`[coaching-plans] progress read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't read the scored calls behind these plans — try again." }, { status: 500 });
  }
  return NextResponse.json({
    available: true,
    olderEnded,
    plans: plans.map((p) => ({
      id: p.id, repId: p.rep_id, repName: name.get(String(p.rep_id)) ?? null, authorName: name.get(String(p.author_id)) ?? null,
      goal: p.goal, elementId: p.element_id, elementLabel: p.element_id ? (ITEMS.get(p.element_id)?.label ?? null) : null, dueOn: p.due_on, createdAt: p.created_at, endedAt: endedAt.get(p.id) ?? null,
      progress: progress.get(p.id) ?? null,
    })),
  });
}

/** The rep's grades on the plan's item: the RECENT_SCORED scored calls before it started, and since (to its end). */
async function readProgress(db: Db, p: Plan, endedAt: string | null): Promise<Progress> {
  const pitches = async (before: boolean) => {
    let q = db.from("pitch_scores_by_channel").select("id").eq("rep_id", p.rep_id).in("channel", [...REMOTE_CONTEXTS]);
    q = before ? q.lt("created_at", p.created_at) : q.gte("created_at", p.created_at);
    if (!before && endedAt) q = q.lt("created_at", endedAt);
    const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(RECENT_SCORED);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Array<{ id: string }>).map((x) => String(x.id));
  };
  const grades = async (ids: string[]) => {
    if (ids.length === 0) return [];
    const { data, error } = await db.from("pitch_score_elements").select("pitch_id, grade").eq("element_id", p.element_id!).in("pitch_id", ids);
    if (error) throw new Error(error.message);
    const by = new Map(((data ?? []) as Array<{ pitch_id: string; grade: string }>).map((g) => [String(g.pitch_id), String(g.grade)]));
    return ids.map((id) => by.get(id)).filter((g): g is string => !!g);
  };
  const [b, s] = await Promise.all([pitches(true), pitches(false)]);
  const [gb, gs] = await Promise.all([grades(b), grades(s)]);
  return planProgress(gb, gs);
}

type Body = { repId?: unknown; goal?: unknown; elementId?: unknown; dueOn?: unknown; end?: unknown };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-coaching-plans-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const body = (await readJsonObject(req).catch(() => null)) as Body | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const admin = createAdminClient();

  if ("end" in body) {
    if (typeof body.end !== "string" || !UUID.test(body.end)) return NextResponse.json({ error: "Which plan?" }, { status: 400 });
    const db = (callerScopedDb(req) ?? (await createClient())) as Db;
    const { data: plan, error } = await db.from("coaching_plans").select("id, rep_id").eq("company_id", mgr.companyId).eq("id", body.end).maybeSingle();
    if (error) return NextResponse.json({ error: "Couldn't read that plan." }, { status: 500 });
    if (!plan) return NextResponse.json({ error: "Plan not found." }, { status: 404 });
    // A manager who is coached can READ their own plan (0509: the rep reads theirs) but never end it: the plan is their
    // coach's to close, as it was their coach's to set (review 2026-12-14).
    if (String((plan as { rep_id: string }).rep_id) === mgr.userId) return NextResponse.json({ error: "Your own plan is ended by the manager who set it." }, { status: 403 });
    const { error: iErr } = await admin.from("coaching_plan_ends").insert({ company_id: mgr.companyId, plan_id: body.end, ended_by: mgr.userId });
    if (iErr?.code === "23505") return NextResponse.json({ error: "That plan was already ended." }, { status: 409 });
    if (iErr) {
      console.error(`[coaching-plans] end failed company=${mgr.companyId}: ${iErr.message}`);
      return NextResponse.json({ error: "Couldn't end the plan." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  const goal = typeof body.goal === "string" ? body.goal.trim() : "";
  if (typeof body.repId !== "string" || !UUID.test(body.repId)) return NextResponse.json({ error: "Pick a rep." }, { status: 400 });
  if (!goal || goal.length > PLAN_GOAL_MAX) return NextResponse.json({ error: `Write the goal (up to ${PLAN_GOAL_MAX} characters).` }, { status: 400 });
  const elementId = body.elementId === undefined || body.elementId === null || body.elementId === "" ? null : body.elementId;
  if (elementId !== null && (typeof elementId !== "string" || !ITEMS.has(elementId))) return NextResponse.json({ error: "That rubric item isn't on the scorecard." }, { status: 400 });
  if (!validDueOn(body.dueOn)) return NextResponse.json({ error: "Pick a due day from today to a year ahead." }, { status: 400 });
  if (body.repId === mgr.userId) return NextResponse.json({ error: "A plan is for someone on your team, not yourself." }, { status: 400 });
  const allowed = await treeAllowsRepChecked(req, body.repId);
  if (allowed === null) return NextResponse.json({ error: "Couldn't check your reporting tree — try again." }, { status: 503 });
  if (!allowed) return NextResponse.json({ error: "That rep isn't on your team." }, { status: 403 });
  const { data: rep, error: rErr } = await admin.from("profiles").select("id").eq("company_id", mgr.companyId).eq("id", body.repId).eq("status", "active").maybeSingle();
  if (rErr) return NextResponse.json({ error: "Couldn't check that rep." }, { status: 500 });
  if (!rep) return NextResponse.json({ error: "That rep isn't active in your company." }, { status: 404 });
  const { data: theirs, error: tErr } = await admin.from("coaching_plans").select("id").eq("company_id", mgr.companyId).eq("rep_id", body.repId).limit(SHOWN);
  if (tErr) {
    if (MISSING.has(String(tErr.code))) return NextResponse.json({ error: NOT_READY }, { status: 503 });
    return NextResponse.json({ error: "Couldn't check the rep's plans." }, { status: 500 });
  }
  const planIds = ((theirs ?? []) as Array<{ id: string }>).map((p) => String(p.id));
  if (planIds.length >= OPEN_PLANS_MAX) {
    const { data: ended, error: xErr } = await admin.from("coaching_plan_ends").select("plan_id").eq("company_id", mgr.companyId).in("plan_id", planIds);
    if (xErr) return NextResponse.json({ error: "Couldn't check the rep's plans." }, { status: 500 });
    if (planIds.length - (ended ?? []).length >= OPEN_PLANS_MAX) return NextResponse.json({ error: `This rep already has ${OPEN_PLANS_MAX} open plans — end one first.` }, { status: 409 });
  }
  const { data: made, error: iErr } = await admin.from("coaching_plans")
    .insert({ company_id: mgr.companyId, rep_id: body.repId, author_id: mgr.userId, goal, element_id: elementId, due_on: body.dueOn })
    .select("id").single();
  // 0513: the database holds the cap too, so two saves at once can't both pass the check above.
  if (iErr?.code === "23514") return NextResponse.json({ error: `This rep already has ${OPEN_PLANS_MAX} open plans — end one first.` }, { status: 409 });
  if (iErr) {
    console.error(`[coaching-plans] create failed company=${mgr.companyId}: ${iErr.message}`);
    return NextResponse.json({ error: "Couldn't save the plan." }, { status: 500 });
  }
  const planId = (made as { id: string }).id;
  // 0510: the rep is told on their bell. The plan is saved either way; a failed notice is logged, not a failed plan.
  // The bell names the sender from payload.agent_name (review 2026-12-14: without it the rep read "A rep set you…").
  const { data: me } = await admin.from("profiles").select("full_name").eq("company_id", mgr.companyId).eq("id", mgr.userId).maybeSingle();
  const myName = ((me as { full_name?: string | null } | null)?.full_name ?? "").trim() || null;
  const { error: nErr } = await admin.from("manager_notifications").insert({
    company_id: mgr.companyId, recipient_id: body.repId, agent_id: mgr.userId, session_id: null, type: "coaching_plan_set",
    payload: { plan_id: planId, goal: goal.length > NOTICE_GOAL ? `${goal.slice(0, NOTICE_GOAL - 1)}…` : goal, ...(myName ? { agent_name: myName } : {}) },
  });
  if (nErr) console.error(`[coaching-plans] notice failed company=${mgr.companyId}: ${nErr.message}`);
  return NextResponse.json({ ok: true, id: planId });
}
