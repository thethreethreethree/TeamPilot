import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { applyAction, FlowError, replayEnrolment, type Activity, type EnrolAction, type Step } from "@/lib/coach/remote/engage/flows";
import { optedOutContacts } from "@/lib/coach/remote/engage/optOut";
import { isOnDeal } from "@/lib/coach/remote/engage/onDeal";
import { recordApiUsage, type ApiCaller } from "./publicApi";

/**
 * POST /api/v1/flows (0433; Engage plan E25; Gong F24.7) — a key with the "flows" scope:
 *   { action: "assign", flowId, dealId, contactId } → { id } — the contact goes into a COMPANY flow (the ones GET lists)
 *     as the deal's rep, made by the key's maker. 409 if they asked not to be contacted (optOut.ts, the app's rule), aren't
 *     on that deal now (onDeal.ts), or are already in it; 404 for a flow, deal or contact the company doesn't have (one answer: no probing).
 *   { action: "unassign", enrolmentId } → { ok } — a 'remove' activity appended at the current step (the app's replay
 *     decides; an enrolment that has ended is 409).
 * Every read and write is pinned to the key's company (service role). Nothing is sent to the customer.
 */
const UUID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assign"), flowId: UUID, dealId: UUID, contactId: UUID }),
  z.object({ action: z.literal("unassign"), enrolmentId: UUID }),
]);
const ROUTE = "/api/v1/flows";

export async function writeFlows(req: Request, caller: ApiCaller): Promise<NextResponse> {
  const done = async (body: Record<string, unknown>, status: number) => {
    await recordApiUsage(caller, ROUTE, status);
    return NextResponse.json(body, { status });
  };
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return done({ error: "Send JSON." }, 400);
  }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return done({ error: "Send {action: \"assign\", flowId, dealId, contactId} or {action: \"unassign\", enrolmentId}." }, 400);
  const body = parsed.data;
  const admin = createAdminClient();
  const co = caller.companyId;

  if (body.action === "assign") {
    const [flow, deal, contact] = await Promise.all([
      admin.from("engage_flows").select("id").eq("company_id", co).eq("id", body.flowId).eq("is_company", true).is("retired_at", null).maybeSingle(),
      admin.from("remote_prospects_current").select("id, rep_id").eq("company_id", co).eq("id", body.dealId).maybeSingle(), // current rep (0457)
      admin.from("contacts").select("id").eq("company_id", co).eq("id", body.contactId).maybeSingle(),
    ]);
    if (flow.error || deal.error || contact.error) return done({ error: "Couldn't read the flow, deal or contact." }, 500);
    if (!flow.data || !deal.data || !contact.data) return done({ error: "No such live company flow, deal or contact." }, 404);
    // E38: only someone on that deal now — the app route's and the agent's rule (onDeal.ts).
    const on = await isOnDeal(admin, co, body.dealId, body.contactId);
    if (on === "failed") return done({ error: "Couldn't check who is on the deal." }, 500);
    if (!on) return done({ error: "That contact isn't on that deal; add them to the deal first." }, 409);
    const out = await optedOutContacts(admin, co, [body.contactId]);
    if (out === "failed") return done({ error: "Couldn't check this person's history." }, 500);
    if (out.has(body.contactId)) return done({ error: "This person asked not to be contacted, so they can't be added to a flow." }, 409);
    const { data, error } = await admin.from("engage_enrolments").insert({ company_id: co, flow_id: body.flowId, prospect_id: body.dealId, contact_id: body.contactId, rep_id: deal.data.rep_id, created_by: caller.createdBy }).select("id").single();
    if (error?.code === "23505") return done({ error: "This person is already in that flow." }, 409);
    if (error || !data) {
      console.error(`[api flows] assign failed company=${co}: ${error?.message}`);
      return done({ error: "Couldn't add them to the flow." }, 500);
    }
    return done({ id: String(data.id) }, 201);
  }

  const { data: en, error: eErr } = await admin.from("engage_enrolments").select("id, flow_id, created_at").eq("company_id", co).eq("id", body.enrolmentId).maybeSingle();
  if (eErr) return done({ error: "Couldn't read the enrolment." }, 500);
  if (!en) return done({ error: "No such enrolment." }, 404);
  const [flow, acts] = await Promise.all([
    admin.from("engage_flows").select("steps").eq("company_id", co).eq("id", en.flow_id).maybeSingle(),
    fetchAllPagedResult<{ step_index: number; action: EnrolAction; created_at: string; snooze_until?: string | null }>((f, t) => admin.from("engage_activities").select("id, step_index, action, created_at, snooze_until").eq("company_id", co).eq("enrolment_id", en.id).order("id").range(f, t), { label: "api enrolment activities", maxRows: 50_000 }),
  ]);
  if (flow.error || acts.error || !flow.data) return done({ error: "Couldn't read this flow." }, 500);
  const steps = flow.data.steps as Step[];
  const history: Activity[] = ((acts.data ?? []) as Array<{ step_index: number; action: EnrolAction; created_at: string; snooze_until?: string | null }>).map((a) => ({ stepIndex: a.step_index, action: a.action, createdAt: a.created_at, snoozeUntil: a.snooze_until ?? null }));
  const now = replayEnrolment(steps, en.created_at, history);
  try {
    applyAction(now.state, now.stepIndex, steps.length, "remove");
  } catch (e) {
    if (e instanceof FlowError) return done({ error: "This person's flow has already ended." }, 409);
    throw e;
  }
  const { error } = await admin.from("engage_activities").insert({ company_id: co, enrolment_id: en.id, step_index: now.stepIndex, action: "remove", outcome: null, note: null, actor_id: caller.createdBy });
  if (error) {
    console.error(`[api flows] unassign failed company=${co}: ${error.message}`);
    return done({ error: "Couldn't take them out of the flow." }, 500);
  }
  return done({ ok: true }, 200);
}
