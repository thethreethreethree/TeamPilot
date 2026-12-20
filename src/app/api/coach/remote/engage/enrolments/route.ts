import { NextRequest, NextResponse, after } from "next/server";
import { runAgentsForCallOutcome, outcomeFireKey } from "@/lib/coach/remote/engage/agents";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { DEFAULT_OUTCOMES, outcomeAction, replayEnrolment, applyAction, FlowError, type Activity, type EnrolAction, type Step } from "@/lib/coach/remote/engage/flows";
import { managerEmails } from "@/lib/coach/remote/engage/managerEmail";
import { EngageReadError, listEngage } from "@/lib/coach/remote/engage/today";
import { optedOutContacts } from "@/lib/coach/remote/engage/optOut";
import { isOnDeal } from "@/lib/coach/remote/engage/onDeal";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";

/**
 * /api/coach/remote/engage/enrolments — people in flows and their steps (plan E1, 0377; Gong F26.3 to-dos, F25.7–F25.9).
 *   GET ?scope=mine|team|<repId>&prospectId=&contactId= → { items } — every enrolment the caller can see, at its current
 *        step. contactId (C-ENG-44): one person's flows across every deal, for their contact page; any scope's rep filter
 *        is dropped then, as it is for prospectId.
 *   POST { action: "enrol", flowId, prospectId, contactId } — the deal's rep becomes the enrolment's rep. Refused when
 *        the contact asked not to be contacted on any flow (an opt-out ends all outreach, plan E2), or isn't on the deal
 *        now (E38, onDeal.ts).
 *   POST { action: "step", enrolmentId, kind, outcome?, note? } — done / skipped / paused / resumed / removed / replied /
 *        meeting booked / opted out. A call step needs an outcome (F25.9); "Meeting booked" and "Asked not to be
 *        contacted" carry their effect on the enrolment (outcomeAction). The replay decides whether it applies.
 *        kind "snooze" + days (1|3|7) puts the current step off until then (0425, F26.3).
 *        templateId (0553, C-ENG-05): on a done email step, the template the email was written from — one the caller
 *        can see — kept for the per-template stats. Refused on anything else.
 * Everything goes through the CALLER's client (0377's policies follow the deal's).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Kinds = ["complete_step", "skip_step", "pause", "resume", "remove", "replied", "meeting_booked", "opted_out", "snooze"] as const;
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enrol"), flowId: z.string().regex(UUID), prospectId: z.string().regex(UUID), contactId: z.string().regex(UUID) }),
  z.object({ action: z.literal("step"), enrolmentId: z.string().regex(UUID), kind: z.enum(Kinds), outcome: z.string().regex(/^[a-z_]{1,40}$/).optional(), note: z.string().trim().max(1000).optional(),
    // 0425 (F26.3): a snooze names how long — 1, 3 or 7 days from now — and nothing else carries a length.
    days: z.union([z.literal(1), z.literal(3), z.literal(7)]).optional(),
    templateId: z.string().regex(UUID).optional() })
    .refine((b) => (b.kind === "snooze") === (b.days !== undefined), { message: "A snooze needs a length (1, 3 or 7 days), and only a snooze has one." }),
]);

const TOGGLES = new Set<EnrolAction>(["pause", "resume", "snooze"]);
const MAX_TOGGLES = 500;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const scope = req.nextUrl.searchParams.get("scope") || "mine";
  const prospectId = req.nextUrl.searchParams.get("prospectId");
  const contactId = req.nextUrl.searchParams.get("contactId");
  if ((scope !== "mine" && scope !== "team" && !UUID.test(scope)) || (prospectId && !UUID.test(prospectId)) || (contactId && !UUID.test(contactId))) return NextResponse.json({ error: "Unknown scope." }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    // Business days are the company's (review 2026-12-14); an unreadable zone falls back to UTC, the old rule.
    const { data: co, error: coErr } = await db.from("companies").select("timezone").eq("id", ctx.companyId).maybeSingle();
    if (coErr) console.error(`[engage] company timezone read failed company=${ctx.companyId}: ${coErr.message}`);
    const timeZone = (co as { timezone?: string | null } | null)?.timezone || "UTC";
    const items = await listEngage(db, { timeZone, repId: prospectId || contactId ? undefined : scope === "team" ? undefined : scope === "mine" ? ctx.userId : scope, prospectId: prospectId ?? undefined, contactId: contactId ?? undefined, managerEmails: (ids) => managerEmails(ctx.companyId, ids) });
    // 0465 (C-ENG-23): a person flagged do-not-contact after they were enrolled — the verdict (optOut.ts), consumed. The
    // screen holds back the send and call links; null = couldn't be checked, said on the step.
    const ids = [...new Set(items.map((i) => i.contactId))];
    const out = ids.length ? await optedOutContacts(createAdminClient(), ctx.companyId, ids) : new Set<string>();
    return NextResponse.json({ items: items.map((i) => ({ ...i, doNotContact: out === "failed" ? null : out.has(i.contactId) })), outcomes: DEFAULT_OUTCOMES, viewerId: ctx.userId });
  } catch (e) {
    if (!(e instanceof EngageReadError)) throw e;
    console.error(`[engage] read failed company=${ctx.companyId}: ${e.message}`);
    return NextResponse.json({ error: "Couldn't load your steps." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-write", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());

  if (body.action === "enrol") {
    const { data: deal, error: dErr } = await db.from("remote_prospects_current").select("id, rep_id, company_id").eq("id", body.prospectId).maybeSingle(); // current rep (0457)
    if (dErr) return NextResponse.json({ error: "Couldn't read this deal." }, { status: 500 });
    if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
    // E38: only someone on this deal now (the agent's rule, 0432; onDeal.ts).
    const on = await isOnDeal(createAdminClient(), ctx.companyId, body.prospectId, body.contactId);
    if (on === "failed") return NextResponse.json({ error: "Couldn't check who is on this deal." }, { status: 500 });
    if (!on) return NextResponse.json({ error: "They're not on this deal — add them to the deal first." }, { status: 409 });
    // An opt-out anywhere ends all outreach to this person — the one rule every enrol path uses (optOut.ts, 0432).
    const out = await optedOutContacts(createAdminClient(), ctx.companyId, [body.contactId]);
    if (out === "failed") return NextResponse.json({ error: "Couldn't check this person's history." }, { status: 500 });
    if (out.has(body.contactId)) return NextResponse.json({ error: "This person asked not to be contacted, so they can't be added to a flow." }, { status: 409 });
    const { data, error } = await db.from("engage_enrolments").insert({ company_id: deal.company_id, flow_id: body.flowId, prospect_id: body.prospectId, contact_id: body.contactId, rep_id: deal.rep_id, created_by: ctx.userId }).select("id").single();
    if (error || !data) {
      if (error?.code === "23505") return NextResponse.json({ error: "This person is already in that flow." }, { status: 409 });
      // The enrol trigger refuses a flow retired since the list loaded (P0001); RLS refuses a flow this person may not
      // use (42501). Both are answers, not failures (review 2026-12-14).
      if (error?.code === "P0001") return NextResponse.json({ error: "That flow can't take new people now — it may have been retired. Reload and pick another." }, { status: 409 });
      if (error?.code === "42501") return NextResponse.json({ error: "You can't add people to that flow." }, { status: 403 });
      console.error(`[engage] enrol failed deal=${body.prospectId}: ${error?.message}`);
      return NextResponse.json({ error: "Couldn't add them to the flow." }, { status: 500 });
    }
    return NextResponse.json({ id: String(data.id) });
  }

  // A step action: replay first, so the answer says when it doesn't apply (the replay would ignore it anyway).
  const { data: en, error: enErr } = await db.from("engage_enrolments").select("id, company_id, flow_id, prospect_id, created_at").eq("id", body.enrolmentId).maybeSingle();
  if (enErr) return NextResponse.json({ error: "Couldn't load this flow." }, { status: 500 });
  if (!en) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const [{ data: flow, error: fErr }, { data: acts, error: aErr }] = await Promise.all([
    db.from("engage_flows").select("steps").eq("id", en.flow_id).maybeSingle(),
    // Every activity, paged (review 2026-12-14): capped at 1000 oldest-first, a later remove or reply was never read back.
    fetchAllPagedResult<{ step_index: number; action: EnrolAction; created_at: string; snooze_until?: string | null }>((f, t) => db.from("engage_activities").select("id, step_index, action, created_at, snooze_until").eq("enrolment_id", en.id).order("id").range(f, t), { label: "enrolment activities", maxRows: 50_000 }),
  ]);
  if (fErr || aErr || !flow) return NextResponse.json({ error: "Couldn't load this flow." }, { status: 500 });
  const steps = flow.steps as Step[];
  const history: Activity[] = ((acts ?? []) as Array<{ step_index: number; action: EnrolAction; created_at: string; snooze_until?: string | null }>).map((a) => ({ stepIndex: a.step_index, action: a.action, createdAt: a.created_at, snoozeUntil: a.snooze_until ?? null }));
  const now = replayEnrolment(steps, en.created_at, history);
  const step = steps[now.stepIndex];
  let kind: EnrolAction = body.kind;
  // 0472: set only when a call step was logged with one of the outcomes — the one that fires call-outcome agents.
  let callOutcome: string | null = null;
  if (body.kind === "complete_step" && step?.kind === "call") {
    if (!body.outcome || !DEFAULT_OUTCOMES.some((o) => o.key === body.outcome)) return NextResponse.json({ error: "Pick how the call went." }, { status: 400 });
    callOutcome = body.outcome;
    kind = outcomeAction(body.outcome); // a booked meeting finishes the enrolment; an opt-out removes it
  }
  // 0553: a template is kept only with a done email step, and only one the caller can see (0466's policies).
  let templateId: string | null = null;
  if (body.templateId) {
    if (body.kind !== "complete_step" || step?.kind !== "email") return NextResponse.json({ error: "A template goes only with a done email step." }, { status: 400 });
    const { data: tpl, error: tErr } = await db.from("email_templates").select("template_id, kind").eq("template_id", body.templateId).order("id", { ascending: false }).limit(1).maybeSingle();
    if (tErr) return NextResponse.json({ error: "Couldn't check that template." }, { status: 500 });
    if (!tpl || tpl.kind !== "template") return NextResponse.json({ error: "That template isn't one you can use." }, { status: 400 });
    templateId = body.templateId;
  }
  // A ceiling on pause, resume and snooze per enrolment (review 2026-12-20): each is a real change, but repeated without
  // end they grew one enrolment past the 50,000-row activity read, which then failed every step and the Team view.
  if (TOGGLES.has(kind) && history.filter((a) => TOGGLES.has(a.action)).length >= MAX_TOGGLES) {
    return NextResponse.json({ error: "This person's flow has been paused, resumed or snoozed too many times. Finish, skip or remove the step instead." }, { status: 409 });
  }
  try {
    applyAction(now.state, now.stepIndex, steps.length, kind);
  } catch (e) {
    if (e instanceof FlowError) {
      return NextResponse.json({ error: now.state === "paused" ? "This person's flow is paused — resume it first." : now.state === "active" ? "That doesn't apply to this step." : "This person's flow has ended." }, { status: 409 });
    }
    throw e;
  }
  const row: Record<string, unknown> = {
    company_id: en.company_id, enrolment_id: en.id, step_index: now.stepIndex, action: kind,
    // An outcome is kept only for a call step logged as done (review 2026-12-14): any other step or action carrying one
    // counted toward the connect rate.
    outcome: callOutcome, note: body.note || null, actor_id: ctx.userId,
    ...(kind === "snooze" ? { snooze_until: new Date(Date.now() + body.days! * 86_400_000).toISOString() } : {}),
  };
  let { data: saved, error } = await db.from("engage_activities").insert(templateId ? { ...row, template_id: templateId } : row).select("id").single();
  // Before 0553 is applied the column is missing: the step is still saved, without the template (never lost).
  if (error && templateId && isMissingColumnError(error, "template_id")) ({ data: saved, error } = await db.from("engage_activities").insert(row).select("id").single());
  // 0556: a second finish of the same step (a double click, two tabs) is refused by the unique index — nothing new saved.
  if (error?.code === "23505") return NextResponse.json({ error: "That step was already recorded.", already: true }, { status: 409 });
  if (error || !saved) {
    console.error(`[engage] step failed enrolment=${en.id}: ${error?.message ?? "no row"}`);
    return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  }
  // 0472 (C-ENG-04): agents whose trigger is "a call ends with this outcome" run after the answer — once per dial, and
  // (2026-12-13) once per deal, outcome and the company's day, so the same call logged here and on its recording acts
  // once. A dial is logged as it ends, so its day is now.
  if (callOutcome && en.prospect_id) {
    const e = { companyId: String(en.company_id), prospectId: String(en.prospect_id), outcome: callOutcome, fireKey: outcomeFireKey({ activityId: String(saved.id) }), at: Date.now() };
    after(() => runAgentsForCallOutcome(createAdminClient(), e));
  }
  return NextResponse.json({ ok: true });
}
