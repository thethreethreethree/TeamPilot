import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { currentDealBrief } from "@/lib/coach/remote/revenue/dealDryRun";
import { loadDealCalls } from "@/lib/coach/remote/revenue/dealCalls";
import { sinceFromRequest } from "@/lib/coach/remote/revenue/briefWindow";
import { basisKey } from "@/lib/coach/remote/revenue/dealBrief";
import { allowedStep, readStepDecisions } from "@/lib/coach/remote/revenue/dealSteps";

/**
 * POST /api/coach/remote/prospects/:pid/brief/steps — Revenue R20a (Gong F20.4): record what was decided on one next step
 * of the deal's CURRENT brief: { briefId, step, decision: "added", taskId } after the step became a to-do (the to-do is
 * created first by the deal route's "todo" action), "declined", or "reopened" (a decline taken back). → { steps }.
 * Written through the caller's client: 0444's insert policy requires their company and id, a deal and brief they can
 * see, and for "added" a to-do linked to this deal. The route first checks the brief is still the deal's current one
 * (a replaced brief's steps are not decided on), that the step exists, and that the decision may follow the step's
 * state (dealSteps.allowedStep) — so an added step can't be declined and a declined one can't be added without reopening.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("added"), briefId: z.number().int().positive(), step: z.number().int().min(0).max(49), taskId: z.string().regex(UUID) }),
  z.object({ decision: z.literal("declined"), briefId: z.number().int().positive(), step: z.number().int().min(0).max(49) }),
  z.object({ decision: z.literal("reopened"), briefId: z.number().int().positive(), step: z.number().int().min(0).max(49) }),
]);

/**
 * GET ?briefId= → { steps } — each step's state now, for the deal's current brief (review fix: the panel checks a step
 * is still open right before it creates a to-do, so a step added in another tab or by a teammate doesn't get a second
 * to-do). 409 when that brief is no longer the current one.
 */
/** The brief on screen is not the current one. `replaced` is the verdict the panel branches on (it reads the current brief
 * itself), since 409 also means "this step is already decided" (2026-12-24 sweep: it said to reload the page). */
const REPLACED = { error: "A newer brief replaced this one.", replaced: true } as const;

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-brief-steps-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  const briefId = Number(req.nextUrl.searchParams.get("briefId"));
  if (!UUID.test(pid) || !Number.isInteger(briefId) || briefId <= 0) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  // The brief's time frame (C-AI-05): the same ?window= the panel read the brief with, so its brief is the current one.
  const frame = sinceFromRequest(req.nextUrl);
  if (!frame) return NextResponse.json({ error: "Pick a time frame from the list." }, { status: 400 });
  const dc = await loadDealCalls(db, pid, { since: frame.since });
  if (dc === "failed") return NextResponse.json({ error: "Couldn't check that step — try again." }, { status: 500 });
  const brief = await currentDealBrief(db, createAdminClient(), pid, ctx.userId, basisKey(dc.calls));
  if (brief === "failed") return NextResponse.json({ error: "Couldn't check that step — try again." }, { status: 500 });
  if (brief === "missing" || !brief || brief.id !== briefId) return NextResponse.json(REPLACED, { status: 409 });
  const steps = await readStepDecisions(db, brief.id);
  if (steps === "failed") return NextResponse.json({ error: "Couldn't check that step — try again." }, { status: 500 });
  return NextResponse.json({ steps });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-brief-steps", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const { data: deal, error: dErr } = await db.from("remote_prospects").select("id, company_id").eq("id", pid).maybeSingle();
  if (dErr) return NextResponse.json({ error: "Couldn't record that — try again." }, { status: 500 });
  if (!deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  // The brief's time frame (C-AI-05): the same ?window= the panel read the brief with, so its brief is the current one.
  const frame = sinceFromRequest(req.nextUrl);
  if (!frame) return NextResponse.json({ error: "Pick a time frame from the list." }, { status: 400 });
  const dc = await loadDealCalls(db, pid, { since: frame.since });
  if (dc === "failed") return NextResponse.json({ error: "Couldn't record that — try again." }, { status: 500 });
  const brief = await currentDealBrief(db, createAdminClient(), pid, ctx.userId, basisKey(dc.calls));
  if (brief === "failed") return NextResponse.json({ error: "Couldn't record that — try again." }, { status: 500 });
  if (brief === "missing" || !brief || brief.id !== body.briefId) return NextResponse.json(REPLACED, { status: 409 });
  if (body.step >= brief.brief.next.length) return NextResponse.json({ error: "That next step isn't in this brief." }, { status: 400 });
  const steps = await readStepDecisions(db, brief.id);
  if (steps === "failed") return NextResponse.json({ error: "Couldn't record that — try again." }, { status: 500 });
  const cur = steps[body.step]?.state ?? "open";
  if (!allowedStep(cur, body.decision)) {
    const why = cur === "added" ? "This step is already a to-do." : cur === "declined" ? "This step was declined — undo that first." : "There's nothing to undo on this step.";
    return NextResponse.json({ error: why, steps }, { status: 409 });
  }
  const { error } = await db.from("deal_step_decisions").insert({
    company_id: deal.company_id, prospect_id: pid, brief_id: brief.id, step: body.step, decision: body.decision,
    task_id: body.decision === "added" ? body.taskId : null, actor_id: ctx.userId,
  });
  if (error) {
    // RLS refusing (e.g. the to-do isn't on this deal) is a 403, said; anything else a 500.
    if (error.code === "42501") return NextResponse.json({ error: "You can't record that on this deal." }, { status: 403 });
    console.error(`[deal-steps] insert failed deal=${pid}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't record that — try again." }, { status: 500 });
  }
  const after = await readStepDecisions(db, brief.id);
  return NextResponse.json({ steps: after === "failed" ? null : after });
}
