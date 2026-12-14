import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { ACTIVITY_KINDS } from "@/lib/coach/remote/dealActivities";
import { recordApiUsage, type ApiCaller } from "./publicApi";
import { stopFlowsOnReply, stopsFlow } from "@/lib/coach/remote/engage/autoStop";

/**
 * POST /api/v1/activities (0438; Engage plan E28; Gong F4.7) — a key with the "activities" scope logs an email, message
 * or meeting from another tool on a deal:
 *   { dealId, kind, occurredAt, source, externalId? } → 201 { ok } · 200 { ok, duplicate: true } when externalId was seen
 * Facts only: no subject, body or address is accepted, so nothing a customer wrote is stored (erasure unchanged).
 * externalId is kept only as a sha-256 hash (per company), so a retried sync doesn't log twice. A time more than a day
 * ahead is refused (a mistake, not a plan — future meetings go to /api/v1/meetings). Pinned to the key's company; an
 * unknown deal is 404. Made by the key's maker.
 * 0478 (C-ENG-06): contactId? — the EloState contact the activity was with (an id, never an address). On an email or
 * message RECEIVED it ends that contact's running flows on the deal as "replied" (autoStop.ts); the answer says how
 * many: { ok, flowsStopped }. A contact the company doesn't have is 404.
 */
const Body = z.object({
  dealId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  kind: z.enum(ACTIVITY_KINDS),
  occurredAt: z.string().datetime({ offset: true }),
  source: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/),
  externalId: z.string().min(1).max(500).optional(),
  contactId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).optional(),
}).strict();
const ROUTE = "/api/v1/activities";
const DAY = 86_400_000;

export async function logActivity(req: Request, caller: ApiCaller, now = Date.now()): Promise<NextResponse> {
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
  if (!parsed.success) {
    return done({ error: `Send {dealId, kind: ${ACTIVITY_KINDS.join(" | ")}, occurredAt: ISO time with offset, source: the tool's name (letters, digits, space . _ -; up to 40), externalId?, contactId?}. No subject or body is accepted.` }, 400);
  }
  const { dealId, kind, occurredAt, source, externalId, contactId } = parsed.data;
  const at = Date.parse(occurredAt);
  if (at > now + DAY) return done({ error: "occurredAt is more than a day ahead. Log what happened; book a future call at /api/v1/meetings." }, 400);
  const admin = createAdminClient();
  const { data: deal, error: dErr } = await admin.from("remote_prospects").select("id").eq("company_id", caller.companyId).eq("id", dealId).maybeSingle();
  if (dErr) return done({ error: "Couldn't read the deal." }, 500);
  if (!deal) return done({ error: "No such deal." }, 404);
  if (contactId) {
    const { data: c, error: cErr } = await admin.from("contacts").select("id").eq("company_id", caller.companyId).eq("id", contactId).maybeSingle();
    if (cErr) return done({ error: "Couldn't read the contact." }, 500);
    if (!c) return done({ error: "No such contact." }, 404);
  }
  // The source is part of the key (review 2026-12-14): two connected tools can both use id "123", and the second was
  // dropped as a duplicate while the caller was told it was logged.
  const refHash = externalId ? createHash("sha256").update(`${source.trim()}\0${externalId}`).digest("hex") : null;
  const { error } = await admin.from("deal_activities").insert({
    company_id: caller.companyId, prospect_id: dealId, kind, occurred_at: new Date(at).toISOString(), source: source.trim(), ref_hash: refHash, actor_id: caller.createdBy, ...(contactId ? { contact_id: contactId } : {}),
  });
  if (error) {
    if (error.code === "23505") return done({ ok: true, duplicate: true }, 200);
    console.error(`[api activities] log failed company=${caller.companyId}: ${error.message}`);
    return done({ error: "Couldn't log the activity." }, 500);
  }
  // C-ENG-06: a reply from a named contact ends their running flows on this deal. A retried sync (duplicate) above
  // never gets here, so a reply is acted on once.
  if (contactId && stopsFlow(kind)) {
    const flowsStopped = await stopFlowsOnReply(admin, { companyId: caller.companyId, dealId, contactId, replyAt: new Date(at).toISOString(), actorId: caller.createdBy, source: source.trim() });
    return done(flowsStopped === null ? { ok: true, flowsStopped: null, note: "Logged; couldn't check this person's flows — the rep sees the reply on the deal." } : { ok: true, flowsStopped }, 201);
  }
  return done({ ok: true }, 201);
}
