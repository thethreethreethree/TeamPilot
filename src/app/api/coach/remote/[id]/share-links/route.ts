import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { recordAudit } from "@/lib/audit/recordAudit";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { OUTSIDE_READER } from "@/lib/api/publicApi";
import { isSalesCall } from "@/lib/coach/v5/salesOnly";
import { newShareToken, sharingEnabled, SHARING_OFF_MESSAGE } from "@/lib/coach/remote/shareLinks";

/**
 * /api/coach/remote/[id]/share-links — a call's customer share links (RSS Phase 10, 0399; Gong F9.11, F9.12).
 *   GET → { enabled, links: [{ id, clip, expiresAt, revokedAt, createdAt, views, lastViewedAt }] } — the call's rep or
 *        a company admin.
 *   POST { startMs?, endMs?, days } → { url } — a new link, shown once (only its hash is kept); a clip shares the
 *        transcript only. Refused while sharing is switched off (D11), for a call with an active hide, or one that
 *        isn't a phone/video sales call.
 *   POST { revoke } → the link stops at once.
 * Service role after the explicit check (the rep or an admin, in their company); every statement pinned to it.
 */
const Body = z.union([
  z.object({ startMs: z.number().int().min(0).optional(), endMs: z.number().int().min(1).optional(), days: z.number().int().min(1).max(90) }),
  z.object({ revoke: z.string().uuid() }),
]);

async function gate(req: NextRequest, id: string) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return { res: NextResponse.json({ error: "Not authenticated." }, { status: 401 }) };
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { res: NextResponse.json({ error: "Call not found." }, { status: 404 }) };
  const admin = createAdminClient();
  const { data: s, error } = await admin.from("coaching_sessions").select("id, agent_id, context, session_kind").eq("company_id", ctx.companyId).eq("id", id).maybeSingle();
  if (error) return { res: NextResponse.json({ error: "Couldn't open the call." }, { status: 500 }) };
  // The call's rep or a company admin; anyone else gets 404 (its existence isn't confirmed).
  if (!s || (s.agent_id !== ctx.userId && !ctx.isAdmin)) return { res: NextResponse.json({ error: "Call not found." }, { status: 404 }) };
  return { ctx, admin, s: s as { id: string; agent_id: string; context: string | null; session_kind: string | null } };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "share-links-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const { id } = await params;
  const g = await gate(req, id);
  if ("res" in g) return g.res;
  const { ctx, admin } = g;
  const { data: links, error } = await admin.from("call_share_links").select("id, start_ms, end_ms, expires_at, revoked_at, created_at").eq("company_id", ctx.companyId).eq("session_id", id).order("created_at", { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: "Couldn't load the share links." }, { status: 500 });
  const ids = ((links ?? []) as Array<{ id: string }>).map((l) => l.id);
  const { data: views, error: vErr } = ids.length
    ? await admin.from("call_share_views").select("link_id, viewed_at").eq("company_id", ctx.companyId).in("link_id", ids).order("id", { ascending: false }).limit(1000)
    : { data: [], error: null };
  if (vErr) return NextResponse.json({ error: "Couldn't load the share links." }, { status: 500 });
  const byLink = new Map<string, { views: number; last: string | null }>();
  for (const v of (views ?? []) as Array<{ link_id: string; viewed_at: string }>) {
    const b = byLink.get(v.link_id) ?? { views: 0, last: null };
    byLink.set(v.link_id, { views: b.views + 1, last: b.last ?? v.viewed_at });
  }
  return NextResponse.json({
    enabled: sharingEnabled(),
    offMessage: sharingEnabled() ? null : SHARING_OFF_MESSAGE,
    links: ((links ?? []) as Array<{ id: string; start_ms: number | null; end_ms: number | null; expires_at: string; revoked_at: string | null; created_at: string }>).map((l) => ({
      id: l.id, clip: l.start_ms === null ? null : { startMs: l.start_ms, endMs: l.end_ms }, expiresAt: l.expires_at, revokedAt: l.revoked_at, createdAt: l.created_at,
      views: byLink.get(l.id)?.views ?? 0, lastViewedAt: byLink.get(l.id)?.last ?? null,
    })),
  });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "share-links-write", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const { id } = await params;
  const g = await gate(req, id);
  if ("res" in g) return g.res;
  const { ctx, admin, s } = g;
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  if ("revoke" in body) {
    const { data, error } = await admin.from("call_share_links").update({ revoked_at: new Date().toISOString() }).eq("company_id", ctx.companyId).eq("session_id", id).eq("id", body.revoke).is("revoked_at", null).select("id");
    if (error) return NextResponse.json({ error: "Couldn't revoke the link." }, { status: 500 });
    if (!data?.length) return NextResponse.json({ error: "Link not found, or already revoked." }, { status: 404 });
    await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "call.share_revoke", objectType: "coaching_session", objectId: id, meta: { linkId: body.revoke } });
    return NextResponse.json({ ok: true });
  }
  if (!sharingEnabled()) return NextResponse.json({ error: SHARING_OFF_MESSAGE }, { status: 403 });
  if ((body.startMs === undefined) !== (body.endMs === undefined) || (body.startMs !== undefined && body.endMs! <= body.startMs)) {
    return NextResponse.json({ error: "A clip needs a start and a later end." }, { status: 400 });
  }
  if (!(s.context === "phone" || s.context === "video") || !isSalesCall(s.session_kind ?? "sales")) {
    return NextResponse.json({ error: "Only phone and video sales calls can be shared." }, { status: 409 });
  }
  // A call with an active hide is never shared (an outside reader is the strictest one, 0337).
  try {
    if ((await hiddenFrom(admin, [id], OUTSIDE_READER)).has(id)) return NextResponse.json({ error: "This call is hidden by a company rule, so it can't be shared." }, { status: 409 });
  } catch {
    return NextResponse.json({ error: "Couldn't check the call. Nothing was shared." }, { status: 500 });
  }
  const { token, hash } = newShareToken();
  const expires = new Date(Date.now() + body.days * 86_400_000).toISOString();
  const { data, error } = await admin.from("call_share_links").insert({
    company_id: ctx.companyId, session_id: id, created_by: ctx.userId, token_hash: hash, start_ms: body.startMs ?? null, end_ms: body.endMs ?? null, expires_at: expires,
  }).select("id").single();
  if (error || !data) {
    console.error(`[share-links] create failed session=${id}: ${error?.message}`);
    return NextResponse.json({ error: "Couldn't make the link." }, { status: 500 });
  }
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "call.share_create", objectType: "coaching_session", objectId: id, meta: { linkId: data.id, clip: body.startMs !== undefined, days: body.days } });
  return NextResponse.json({ id: data.id, url: `${new URL(req.url).origin}/share/${token}` });
}
