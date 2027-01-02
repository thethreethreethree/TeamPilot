import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { askCoach } from "@/lib/coach/remote/askCoach";
import { agentRunKey } from "@/lib/coach/remote/askRunKey";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { erasedAmong } from "@/lib/coach/erasedRefusal";

/**
 * /api/coach/remote/on-demand-agents — on-demand agents (Engage plan E9, 0389; Gong F27.2). Through the caller's own
 * client, so RLS decides: everyone in the company reads them; only a sales-coach manager adds or retires one.
 *   GET → { agents: [{ id, name, instruction, created_at, reference }] } — the company's live ones, newest first;
 *     `reference` is the document's name and length (C-AI-25, 0491), or null — its text is read only by a run.
 *   POST { name, instruction, reference?: { name, text } } → { id } (managers; the document is fixed with the agent).
 *   POST { retire: id } → { ok } (managers; retiring is the only change, 0389).
 *   POST { run: id, sessionIds (1-10) } → { answer, citations } | { answer: null, suppressed } — the saved instruction
 *     asked of the deal's calls through Ask Coach as the asker (each call opened with their access; hidden calls stay
 *     hidden), with its reference document beside them. Nothing is acted on and the answer isn't saved. The run holds a
 *     claim while it answers (askRunKey.agentRunKey, aiRunClaim): the same agent on the same calls pressed again while it
 *     runs is a 409 with `building: true`, and nothing is paid for twice.
 */
export const maxDuration = 60;

const Body = z.union([
  z.object({
    name: z.string().trim().min(1).max(80),
    instruction: z.string().trim().min(10).max(1000),
    // 0491's bounds: a name and 20-20,000 characters of text, or no document.
    reference: z.object({ name: z.string().trim().min(1).max(80), text: z.string().trim().min(20).max(20_000) }).optional(),
  }),
  z.object({ retire: z.string().uuid() }),
  z.object({ run: z.string().uuid(), sessionIds: z.array(z.string().uuid()).min(1).max(10) }),
]);

const MAX_LIVE_AGENTS = 200;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "on-demand-agents-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  // Every live agent, paged (review 2026-12-20): capped at the newest 50, the 51st pushed the oldest out of the Ask box
  // and the editor while an agent action pointing at it still ran. New ones are capped at MAX_LIVE_AGENTS below.
  const { data, error } = await fetchAllPagedResult<{ id: string; name: string; instruction: string; created_at: string; reference_name: string | null; reference_text: string | null }>(
    (f, t) => db.from("on_demand_agents").select("id, name, instruction, created_at, reference_name, reference_text").eq("company_id", ctx.companyId).is("retired_at", null).order("created_at", { ascending: false }).order("id", { ascending: false }).range(f, t),
    { label: "on-demand agents", maxRows: 1_000 },
  );
  if (error) {
    console.error(`[on-demand-agents] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load on-demand agents." }, { status: 500 });
  }
  // The list carries only the document's name and length: fifty 20,000-character texts would ride on every Ask box.
  // (The count is taken here, not in a generated column: 0389's whole-row guard sees a generated column as NULL in a
  // BEFORE trigger, so one would have refused every retire — second review, caught by the SQL claim.)
  const agents = (data ?? []).map(({ reference_name, reference_text, ...a }) => ({
    ...a,
    reference: reference_name && reference_text ? { name: String(reference_name), chars: String(reference_text).length } : null,
  }));
  return NextResponse.json({ agents });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "on-demand-agents-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  if ("run" in body) {
    // An AI call each: Ask Coach's own rate (20 a minute), counted separately (the limiter is per instance and per id).
    const runLimited = rateLimit(req, { id: "on-demand-agents-run", windowMs: 60_000, max: 20 });
    if (runLimited) return runLimited;
    const { data: a, error } = await db.from("on_demand_agents").select("id, instruction, reference_name, reference_text").eq("company_id", ctx.companyId).eq("id", body.run).is("retired_at", null).maybeSingle();
    if (error) return NextResponse.json({ error: "Couldn't open that agent — try again." }, { status: 500 });
    if (!a) return NextResponse.json({ error: "That agent isn't available (it may have been retired)." }, { status: 404 });
    // One paid run at a time per asker, agent and calls (sweep 2026-12-25): the answer is never saved, so a second press
    // while the first is still running found nothing and paid again. It now gets the 409 busy answer and pays nothing.
    // An erased call has no words left (§3.1.1): left out, as the Ask box leaves it out (cross-exam round 73), so every
    // call erased says so instead of "no transcript yet, upload the recording". A failed check asks as before.
    const erased = await erasedAmong(db, body.sessionIds);
    const runIds = erased ? body.sessionIds.filter((id) => !erased.has(id)) : body.sessionIds;
    if (runIds.length === 0) return NextResponse.json({ error: body.sessionIds.length === 1 ? "This call was erased at a customer's request, so there's nothing left in it to ask about." : "These calls were erased at a customer's request, so there's nothing left in them to ask about.", erased: true }, { status: 410 });
    const key = agentRunKey(ctx.userId, body.run, runIds);
    return withAiRunClaim({ key, companyId: ctx.companyId, maxDurationSeconds: maxDuration, label: "on-demand-agents" }, async () => {
      const r = await askCoach({ db, companyId: ctx.companyId, userId: ctx.userId, sessionIds: runIds, question: String(a.instruction), chatId: null, save: false,
        ...(a.reference_name && a.reference_text ? { reference: { name: String(a.reference_name), text: String(a.reference_text) } } : {}) });
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
      if (r.suppressed) return NextResponse.json({ answer: null, suppressed: true });
      return NextResponse.json({ answer: r.answer, citations: r.citations });
    });
  }
  if ("retire" in body) {
    const { data, error } = await db.from("on_demand_agents").update({ retired_at: new Date().toISOString() }).eq("company_id", ctx.companyId).eq("id", body.retire).is("retired_at", null).select("id");
    if (error) {
      if (error.code === "42501") return NextResponse.json({ error: "Only a manager or admin can retire on-demand agents." }, { status: 403 });
      console.error(`[on-demand-agents] retire failed company=${ctx.companyId}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't retire it." }, { status: 500 });
    }
    // RLS hides a row a non-manager may not update: 0 rows is "not yours to retire, or already retired".
    if (!data?.length) return NextResponse.json({ error: "Not found, already retired, or only a manager can retire it." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }
  // A ceiling on live agents (review 2026-12-20), so the list above always holds every one.
  const { count: live, error: cErr } = await db.from("on_demand_agents").select("id", { count: "exact", head: true }).eq("company_id", ctx.companyId).is("retired_at", null);
  if (cErr) return NextResponse.json({ error: "Couldn't save it." }, { status: 500 });
  if ((live ?? 0) >= MAX_LIVE_AGENTS) return NextResponse.json({ error: `Your company has ${MAX_LIVE_AGENTS} on-demand agents. Retire one you no longer use, then add this one.` }, { status: 409 });
  const { data, error } = await db.from("on_demand_agents").insert({ company_id: ctx.companyId, created_by: ctx.userId, name: body.name, instruction: body.instruction, reference_name: body.reference?.name ?? null, reference_text: body.reference?.text ?? null }).select("id").single();
  if (error || !data) {
    if (error?.code === "42501") return NextResponse.json({ error: "Only a manager or admin can make on-demand agents." }, { status: 403 });
    console.error(`[on-demand-agents] create failed company=${ctx.companyId}: ${error?.message}`);
    return NextResponse.json({ error: "Couldn't save it." }, { status: 500 });
  }
  return NextResponse.json({ id: data.id });
}
