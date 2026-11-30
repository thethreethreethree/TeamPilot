import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { grantsForCall } from "@/lib/coach/remote/callGrants";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";

/**
 * /api/coach/remote/:id/share-colleague — share a call with a colleague, with a note (RSS Phase 15b; Gong F9.10).
 *   GET    → { shares: [{ grantId, granteeId, granteeName, note, createdAt }] } — the caller's own active shares of it.
 *   POST   { granteeId, note? } → the colleague can open the call (an access grant, 0336, as an admin's would be); the
 *            colleague and the call's rep are told in the bell; audited (call.grant, kind "colleague").
 *   DELETE { grantId } → takes back a share the caller made.
 *
 * WHO MAY SHARE: anyone who can open the call — proved by opening it through their own client (getSession: the tree,
 * grants aside, and a hidden call is a 404). A call hidden from the colleague by a company phrase isn't shared (they
 * couldn't open it). The grant is written with the service role, pinned to the caller's company, as 0336 has no
 * insert policy. The note is the grant's reason (1-300 characters), shown to the colleague when they open the call.
 */
const Post = z.object({ granteeId: z.string().uuid(), note: z.string().trim().max(300).optional() }).strict();
const Del = z.object({ grantId: z.string().uuid() }).strict();
const DEFAULT_NOTE = "Shared with you to listen to.";

async function open(req: NextRequest, id: string) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return { res: NextResponse.json({ error: "Not authenticated." }, { status: 401 }) } as const;
  const session = await getSession(id, callerScopedDb(req) ?? (await createClient()));
  if (!session) return { res: NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 }) } as const;
  if (!isRemoteContext(session.context)) return { res: NextResponse.json({ error: "Sharing is for phone and video calls." }, { status: 400 }) } as const;
  return { ctx, session, admin: createAdminClient() } as const;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "call-share-colleague-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const { id } = await params;
  const g = await open(req, id);
  if ("res" in g) return g.res;
  try {
    const mine = (await grantsForCall(g.admin, g.ctx.companyId, id)).filter((x) => x.active && x.grantedBy === g.ctx.userId);
    const ids = [...new Set(mine.map((x) => x.granteeId))];
    const { data: profs, error } = ids.length ? await g.admin.from("profiles").select("id, full_name").eq("company_id", g.ctx.companyId).in("id", ids) : { data: [], error: null };
    if (error) throw new Error(error.message);
    const name = new Map(((profs ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [String(p.id), p.full_name ?? "A teammate"]));
    return NextResponse.json({ shares: mine.map((x) => ({ grantId: x.id, granteeId: x.granteeId, granteeName: name.get(x.granteeId) ?? "A teammate", note: x.reason, createdAt: x.createdAt })) });
  } catch (e) {
    console.error(`[share-colleague] read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load who you've shared it with." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "call-share-colleague-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const { id } = await params;
  const g = await open(req, id);
  if ("res" in g) return g.res;
  const body = await readBody(req, Post);
  if (body instanceof NextResponse) return body;
  if (body.granteeId === g.ctx.userId) return NextResponse.json({ error: "You can already open this call." }, { status: 400 });
  if (body.granteeId === g.session.agentId) return NextResponse.json({ error: "That's the rep on this call — they can already open it." }, { status: 400 });
  const { data: who, error: wErr } = await g.admin.from("profiles").select("id, full_name, status").eq("id", body.granteeId).eq("company_id", g.ctx.companyId).maybeSingle();
  if (wErr) {
    console.error(`[share-colleague] person read failed session=${id}: ${wErr.message}`);
    return NextResponse.json({ error: "Couldn't share the call." }, { status: 500 });
  }
  if (!who || who.status === "removed") return NextResponse.json({ error: "That person isn't on your team." }, { status: 404 });
  let hidden: Set<string>;
  let grants: Awaited<ReturnType<typeof grantsForCall>>;
  try {
    hidden = await hiddenFrom(g.admin, [id], body.granteeId);
    grants = await grantsForCall(g.admin, g.ctx.companyId, id);
  } catch (e) {
    console.error(`[share-colleague] checks failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't share the call." }, { status: 500 });
  }
  if (hidden.has(id)) return NextResponse.json({ error: "This call is hidden from them (a company rule, or its rep made it private), so it can't be shared with them." }, { status: 409 });
  if (grants.some((x) => x.active && x.granteeId === body.granteeId)) return NextResponse.json({ error: "They already have this call shared with them." }, { status: 409 });
  const note = body.note && body.note.length ? body.note : DEFAULT_NOTE;
  const { data: row, error } = await g.admin
    .from("call_access_grants")
    .insert({ company_id: g.ctx.companyId, session_id: id, grantee_id: body.granteeId, granted_by: g.ctx.userId, reason: note })
    .select("id")
    .maybeSingle();
  if (error || !row) {
    console.error(`[share-colleague] insert failed session=${id}: ${error?.message ?? "no row"}`);
    return NextResponse.json({ error: "Couldn't share the call." }, { status: 500 });
  }
  await recordAudit(g.admin, { companyId: g.ctx.companyId, actorId: g.ctx.userId, action: "call.grant", objectType: "coaching_session", objectId: id, meta: { grantId: row.id, granteeId: body.granteeId, kind: "colleague" } });
  const { data: me } = await g.admin.from("profiles").select("full_name").eq("id", g.ctx.userId).eq("company_id", g.ctx.companyId).maybeSingle();
  const sharer = (me?.full_name as string | null) ?? null;
  // The colleague and the call's rep are told (the rep always learns who can hear their call). Best-effort.
  const recipients: Array<[string, "rep" | "grantee"]> = [[body.granteeId, "grantee"]];
  if (g.session.agentId !== g.ctx.userId) recipients.push([g.session.agentId, "rep"]);
  // The bell keeps one notice per (recipient, type, call) (0242). A second share of the same call REFRESHES that notice —
  // the newest sharer and colleague, unread again — rather than being dropped (review 2026-11-30: the rep never learned
  // of a second colleague). The same refresh form as feedback_requested (notify.ts).
  const now = new Date().toISOString();
  const { error: nErr } = await g.admin.from("manager_notifications").upsert(
    recipients.map(([recipient, role]) => ({
      company_id: g.ctx.companyId,
      recipient_id: recipient,
      agent_id: g.session.agentId,
      session_id: id,
      type: "call_access_granted",
      payload: { role, client_label: g.session.clientLabel ?? null, grantee_name: (who.full_name as string | null) ?? null, sharer_name: sharer },
      created_at: now,
      read_at: null,
    })),
    { onConflict: "recipient_id,type,session_id" },
  );
  if (nErr) console.error(`[share-colleague] notify failed session=${id}: ${nErr.message}`);
  return NextResponse.json({ ok: true, grantId: row.id }, { status: 201 });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "call-share-colleague-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const { id } = await params;
  // Taking back one's own share doesn't need the call to still be open to you (review 2026-11-30: a manager moved off
  // the rep's team couldn't revoke the shares they'd made). The grant itself is the proof: the caller made it, in
  // their company.
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const g = { ctx, admin: createAdminClient() };
  const body = await readBody(req, Del);
  if (body instanceof NextResponse) return body;
  let grant;
  try {
    grant = (await grantsForCall(g.admin, g.ctx.companyId, id)).find((x) => x.id === body.grantId);
  } catch (e) {
    console.error(`[share-colleague] read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't take the share back." }, { status: 500 });
  }
  if (!grant || grant.grantedBy !== g.ctx.userId) return NextResponse.json({ error: "Share not found." }, { status: 404 });
  if (!grant.active) return NextResponse.json({ ok: true, alreadyRevoked: true });
  const { error } = await g.admin.from("call_access_revocations").insert({ grant_id: grant.id, company_id: g.ctx.companyId, revoked_by: g.ctx.userId });
  if (error && error.code !== "23505") {
    console.error(`[share-colleague] revoke failed grant=${grant.id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't take the share back." }, { status: 500 });
  }
  await recordAudit(g.admin, { companyId: g.ctx.companyId, actorId: g.ctx.userId, action: "call.grant_revoke", objectType: "coaching_session", objectId: id, meta: { grantId: grant.id, granteeId: grant.granteeId, kind: "colleague" } });
  return NextResponse.json({ ok: true });
}
