import { NextRequest, NextResponse, after } from "next/server";
import { DEAL_JUST_ERASED_LINE } from "@/lib/coach/remote/revenue/dealEraseWait";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { loadDealCalls } from "@/lib/coach/remote/revenue/dealCalls";
import { notOpenableBy } from "@/lib/coach/remote/revenue/briefAccess";
import { allowed, REVIEW_CALLS, REVIEW_LINES } from "@/lib/coach/remote/revenue/playbook";
import { coerceValue, replayFields, sameValue, withoutHiddenAnswers, type AiField } from "@/lib/coach/remote/revenue/aiFields";
import { runAgentsForFieldChanged, changeFireKey } from "@/lib/coach/remote/engage/agents";
import { fillAiFields, readFieldEvents } from "@/lib/coach/remote/revenue/aiFieldsRun";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { aiFieldsRunKey } from "@/lib/coach/paidRunKeys";

export const maxDuration = 90;

/**
 * /api/coach/remote/prospects/:pid/ai-fields — a deal's AI fields (0470; Gong gap C-AI-09).
 *   GET → { available, fields, values, canValidate } — the company's fields and each one's current value (replayFields).
 *   POST { action: "fill" }                        — read the deal's latest calls (up to 5) and answer each field;
 *        { action: "write", fieldId, value }       — a person's value, in the field's type;
 *        { action: "validate" | "clear", fieldId }.
 * The deal, its calls and its values are read through the CALLER's client (prospects' and calls' RLS, the tree, hidden
 * calls), so the AI only reads calls this person may open. A person's value goes through the caller's client (0470's
 * policy: only the deal's rep or a manager the tree allows validates); the AI's answers are written with the service
 * role after those reads, and only where they cite a line (0373's split).
 * A fill holds a run claim per deal (sweep 2026-12-26): a second press while one is still reading is a 409 `building`,
 * never paid twice.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING = new Set(["PGRST205", "42P01", "42883"]);
const FieldId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("fill") }),
  z.object({ action: z.literal("write"), fieldId: FieldId, value: z.union([z.string().max(500), z.number(), z.boolean()]) }),
  z.object({ action: z.literal("validate"), fieldId: FieldId }),
  z.object({ action: z.literal("clear"), fieldId: FieldId }),
]);

type Db = ReturnType<typeof createAdminClient>;

async function load(db: Db, pid: string) {
  const { data: deal, error: dErr } = await db.from("remote_prospects_current").select("id, rep_id, company_id").eq("id", pid).maybeSingle(); // current rep (0457)
  if (dErr) return null;
  if (!deal) return { deal: null, fields: null, events: [] };
  const { data: set, error: sErr } = await db.from("deal_ai_fields_current").select("fields").maybeSingle();
  if (sErr) return MISSING.has(String(sErr.code)) ? ("missing" as const) : null;
  if (!set) return { deal, fields: null, events: [] };
  const events = await readFieldEvents(db as never, String(deal.company_id), pid);
  if (!events) return null;
  return { deal, fields: set.fields as AiField[], events };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-ai-fields", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as Db;
  const r = await load(db, pid);
  if (r === "missing") return NextResponse.json({ available: false });
  if (!r) return NextResponse.json({ error: "Couldn't load this deal's AI fields." }, { status: 500 });
  if (!r.deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  if (!r.fields) return NextResponse.json({ available: true, fields: null, values: [] });
  // The policy decides who validates; this only says whether to show the button (the deal's rep, a manager or admin,
  // who can only see this deal at all if the tree allows it).
  const lead = r.deal.rep_id === ctx.userId || ctx.isAdmin || (await db.rpc("is_sales_coach_manager")).data === true;
  // An AI answer rests on the calls it cites; one citing a call hidden from this reader is left out for them.
  const views = replayFields(r.events, r.fields);
  let hidden: Set<string>;
  try {
    hidden = await notOpenableBy(db, createAdminClient(), ctx.userId, views.flatMap((v) => (v.ai?.cites ?? []).map((c) => c.sessionId)));
  } catch {
    return NextResponse.json({ error: "Couldn't load this deal's AI fields." }, { status: 500 });
  }
  return NextResponse.json({ available: true, fields: r.fields, values: withoutHiddenAnswers(views, hidden), canValidate: lead });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ pid: string }> }) {
  const limited = rateLimit(req, { id: "remote-deal-ai-fields-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const { pid } = await params;
  if (!UUID.test(pid)) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  const db = (callerScopedDb(req) ?? (await createClient())) as unknown as Db;
  const r = await load(db, pid);
  if (r === "missing") return NextResponse.json({ error: "AI fields are not available on this account yet." }, { status: 503 });
  if (!r) return NextResponse.json({ error: "Couldn't load this deal's AI fields." }, { status: 500 });
  if (!r.deal) return NextResponse.json({ error: "Deal not found." }, { status: 404 });
  if (!r.fields) return NextResponse.json({ error: "Your company hasn't set up AI fields yet." }, { status: 409 });

  if (body.action !== "fill") {
    const i = r.fields.findIndex((f) => f.id === body.fieldId);
    if (i < 0) return NextResponse.json({ error: "That field isn't on your company's list." }, { status: 400 });
    const f = r.fields[i]!;
    const v = replayFields(r.events, r.fields)[i]!;
    if (!allowed(v.state, body.action)) {
      return NextResponse.json({ error: body.action === "validate" ? "Set the value first, then validate it." : "That change doesn't apply to this field." }, { status: 409 });
    }
    const value = body.action === "write" ? coerceValue(f, body.value) : null;
    if (body.action === "write" && !value) return NextResponse.json({ error: f.type === "choice" ? "Pick one of the field's choices." : "That value doesn't fit this field." }, { status: 400 });
    const { error } = await db.from("deal_ai_field_values").insert({
      company_id: r.deal.company_id, prospect_id: pid, field_id: f.id, field_type: f.type, action: body.action, value, actor_id: ctx.userId,
    });
    if (error) {
      // `changed` is the verdict the panel branches on: it reads the fields again itself (2026-12-24 sweep: this said
      // to refresh the page).
      if (error.code === "42501") return NextResponse.json(body.action === "validate" ? { error: "Only the deal's rep or their manager can validate a value." } : { error: "That field changed since you opened it.", changed: true }, { status: 403 });
      console.error(`[deal-ai-fields] value failed deal=${pid}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't save that value." }, { status: 500 });
    }
    // 0550 (C-AI-19): a person's value that really changed the field runs the agents watching it, after the reply. Only a
    // person's write or clear: the AI's fill never fires it, so an agent that fills fields can't wake itself.
    if ((body.action === "write" || body.action === "clear") && !sameValue(v.value, value)) {
      // The field's earlier events count is the "from" of the fire key: a double save of the same change shares it and runs
      // the agents once; a later change has more events before it (review 2026-12-20).
      const prior = r.events.filter((e) => e.fieldId === f.id).length;
      const fireKey = changeFireKey(pid, `field:${f.id}`, prior, JSON.stringify(value ?? null));
      after(() => runAgentsForFieldChanged(createAdminClient(), { companyId: String(r.deal!.company_id), prospectId: pid, field: "custom", fieldId: f.id, fireKey }));
    }
    return NextResponse.json({ ok: true });
  }

  // The deal's latest calls the caller may open, newest first (dealCalls.ts, through the caller's client).
  const dc = await loadDealCalls(db as never, pid, { maxCalls: REVIEW_CALLS, maxLines: REVIEW_LINES });
  if (dc === "failed") return NextResponse.json({ error: "Couldn't read this deal's calls." }, { status: 500 });
  if (!dc.linked) return NextResponse.json({ error: "Link calls to this deal first — the AI fields are read from its calls." }, { status: 409 });
  if (!dc.calls.length) return NextResponse.json({ error: "This deal's calls have no transcripts to read yet." }, { status: 409 });
  const companyId = String(r.deal.company_id);
  const calls = dc.calls;
  return withAiRunClaim({ key: aiFieldsRunKey(pid), companyId, maxDurationSeconds: maxDuration, label: "deal-ai-fields" }, async () => {
    const fr = await fillAiFields(createAdminClient(), { companyId, prospectId: pid, actorId: ctx.userId, calls });
    if (fr === "suppressed") return NextResponse.json({ error: "The coach isn't answering on this account right now." }, { status: 409 });
    if (fr === "unusable") return NextResponse.json({ error: "The AI's answer didn't come back usable — try again." }, { status: 502 });
    if (fr === "just_erased") return NextResponse.json({ error: DEAL_JUST_ERASED_LINE }, { status: 409 });
    if (fr === "no_fields") return NextResponse.json({ error: "Your company hasn't set up AI fields yet." }, { status: 409 });
    if (fr === "failed" || fr === "unchanged") return NextResponse.json({ error: "The fields were read but couldn't be saved — try again." }, { status: 500 });
    return NextResponse.json({ ok: true, found: fr.found, of: fr.of, calls: fr.calls });
  });
}
