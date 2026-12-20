import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";

/**
 * /api/coach/remote/[id]/hidden — is this call hidden by a phrase (0337, F33.8), and by which. Company-pinned.
 *   GET  → { hidden, private, phrases, canSee, hides: [{ id, phrase }] } (private: 0418, said to those it's hidden from). Anyone in the company: a manager the call is hidden
 *          from sees WHY ("the reason shown"), never the call; the rep and admins see it's hidden from others.
 *   POST { hideId } → an admin unhides (call_unhides; sticks for that phrase). Audited.
 */
const Unhide = z.object({ hideId: z.string().uuid() });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(admin: ReturnType<typeof createAdminClient>, companyId: string, id: string) {
  const { data: hides, error } = await admin.from("call_hides").select("id, phrase").eq("company_id", companyId).eq("session_id", id);
  if (error) throw new Error(error.message);
  const rows = (hides ?? []) as Array<{ id: string; phrase: string }>;
  if (!rows.length) return [];
  const { data: un, error: uErr } = await admin.from("call_unhides").select("hide_id").eq("company_id", companyId).in("hide_id", rows.map((h) => h.id));
  if (uErr) throw new Error(uErr.message);
  const gone = new Set(((un ?? []) as Array<{ hide_id: string }>).map((u) => String(u.hide_id)));
  return rows.filter((h) => !gone.has(String(h.id))).map((h) => ({ id: String(h.id), phrase: h.phrase }));
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "call-hidden-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const admin = createAdminClient();
  try {
    // The call must be this company's before anything is said about it (review 2026-12-21): the private lookup below
    // isn't company-pinned, so another company's call id answered whether that call was private.
    const { count, error: cErr } = await admin.from("coaching_sessions").select("id", { count: "exact", head: true }).eq("company_id", ctx.companyId).eq("id", id);
    if (cErr) throw new Error(cErr.message);
    if (!count) return NextResponse.json({ error: "Call not found." }, { status: 404 });
    const active = await load(admin, ctx.companyId, id);
    // The database's own verdict (rss_call_hidden_for: a phrase hide, or a private mark — 0418/0419), asked every time,
    // never re-derived here (§2.2). Review 2026-11-30: answering "visible" when no phrase hid the call told a viewer a
    // private call was open to them.
    const canSee = !(await hiddenFrom(admin, [id], ctx.userId)).has(id);
    // Whether its rep made it private — said only to someone it's hidden from (the rep and those who still see it are
    // told by the private toggle itself).
    let isPrivate = false;
    if (!canSee && !active.length) {
      const { data, error } = await admin.rpc("rss_call_private", { p_session: id });
      if (error) throw new Error(error.message);
      isPrivate = data === true;
    }
    return NextResponse.json({ hidden: active.length > 0, private: isPrivate, phrases: [...new Set(active.map((h) => h.phrase))], canSee, hides: ctx.isAdmin ? active : [] });
  } catch (e) {
    console.error(`[call-hidden] read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't check whether this call is hidden." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "call-hidden-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can unhide a call." }, { status: 403 });
  const body = await readBody(req, Unhide);
  if (body instanceof NextResponse) return body;
  const { id } = await params;
  const admin = createAdminClient();
  const active = await load(admin, ctx.companyId, id).catch(() => null);
  if (active === null) return NextResponse.json({ error: "Couldn't unhide it." }, { status: 500 });
  if (!active.some((h) => h.id === body.hideId)) return NextResponse.json({ error: "That hide isn't active on this call." }, { status: 404 });
  const { error } = await admin.from("call_unhides").insert({ hide_id: body.hideId, company_id: ctx.companyId, unhidden_by: ctx.userId });
  if (error && error.code !== "23505") {
    console.error(`[call-hidden] unhide failed hide=${body.hideId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't unhide it." }, { status: 500 });
  }
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "call.unhide", objectType: "coaching_session", objectId: id, meta: { hideId: body.hideId } });
  return NextResponse.json({ ok: true });
}
