import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { recordAudit } from "@/lib/audit/recordAudit";
import { newApiKey } from "@/lib/api/publicApi";
import { normalizeEntry, validEntry } from "@/lib/api/ipAllow";

/**
 * /api/coach/remote/settings/api-keys — the company's API keys (Engage plan E3, 0378). Company admins only.
 *   GET → { keys } — name, prefix, scopes, made, revoked, requests in the last 24 hours, last used, and makerLeft:
 *         the person who made it is no longer an active member, so the key no longer works (authenticateApiKey).
 *   POST { name, scopes } → { key } — the key, shown ONCE (only its hash is stored); recorded in the audit log.
 *   POST { revoke: id } → revoked for good; recorded.
 * Writes use the service role after the admin check, pinned to the admin's company (0378 has no write policy).
 */
const Body = z.union([
  // allowedIps (0393, E15): trusted addresses or CIDR ranges; none = anywhere.
  z.object({ name: z.string().trim().min(1).max(60), scopes: z.array(z.enum(["read", "mcp", "upload", "flows", "meetings", "activities"])).min(1).max(6), allowedIps: z.array(z.string().trim().min(2).max(50)).max(20).optional() }),
  z.object({ revoke: z.string().uuid() }),
]);

const KEY_LIST_MAX = 100;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "api-keys-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can manage API keys." }, { status: 403 });
  const admin = createAdminClient();
  const { data, error } = await admin.from("api_keys").select("id, name, prefix, scopes, created_at, revoked_at, allowed_ips, created_by").eq("company_id", ctx.companyId)
    // Live keys first, then newest, id last (review 2026-12-14): revoked keys pile up, and a list cut at 100 by date alone
    // could hide an older live key an admin needs to find and revoke.
    .order("revoked_at", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(KEY_LIST_MAX);
  if (error) return NextResponse.json({ error: "Couldn't load API keys." }, { status: 500 });
  // Which makers are still active members: the same rule the key check applies, so the list never shows a dead key as live.
  const makerIds = [...new Set((data ?? []).map((k) => String(k.created_by)))];
  const active = new Set<string>();
  if (makerIds.length) {
    const { data: makers, error: mErr } = await admin.from("profiles").select("id, status").eq("company_id", ctx.companyId).in("id", makerIds);
    if (mErr) return NextResponse.json({ error: "Couldn't load API keys." }, { status: 500 });
    for (const m of makers ?? []) if (m.status === "active") active.add(String(m.id));
  }
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const keys = [];
  for (const k of (data ?? []) as Array<{ id: string; name: string; prefix: string; scopes: string[]; created_at: string; revoked_at: string | null; allowed_ips: string[] | null; created_by: string }>) {
    const [{ count, error: cErr }, { data: last, error: lErr }] = await Promise.all([
      admin.from("api_usage").select("id", { count: "exact", head: true }).eq("company_id", ctx.companyId).eq("key_id", k.id).gte("at", since),
      admin.from("api_usage").select("at").eq("company_id", ctx.companyId).eq("key_id", k.id).order("at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (cErr || lErr) return NextResponse.json({ error: "Couldn't load API key usage." }, { status: 500 });
    keys.push({ id: k.id, name: k.name, prefix: k.prefix, scopes: k.scopes, createdAt: k.created_at, revokedAt: k.revoked_at, requests24h: count ?? 0, lastUsedAt: last?.at ?? null, allowedIps: k.allowed_ips ?? null, makerLeft: !active.has(String(k.created_by)) });
  }
  // capped: more keys exist than are listed (all of them revoked unless a company has KEY_LIST_MAX live keys).
  return NextResponse.json({ keys, capped: (data ?? []).length >= KEY_LIST_MAX });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "api-keys-write", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a company admin can manage API keys." }, { status: 403 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const admin = createAdminClient();
  if ("revoke" in body) {
    const { data, error } = await admin.from("api_keys").update({ revoked_at: new Date().toISOString() }).eq("company_id", ctx.companyId).eq("id", body.revoke).is("revoked_at", null).select("id");
    if (error) return NextResponse.json({ error: "Couldn't revoke that key." }, { status: 500 });
    if (!data?.length) return NextResponse.json({ error: "Key not found, or already revoked." }, { status: 404 });
    await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "api_key.revoke", objectType: "api_key", objectId: body.revoke });
    return NextResponse.json({ ok: true });
  }
  const ips = [...new Set((body.allowedIps ?? []).map((x) => normalizeEntry(x)).filter(Boolean))];
  const bad = ips.find((x) => !validEntry(x));
  if (bad) return NextResponse.json({ error: `“${bad}” isn't an IP address or range (e.g. 203.0.113.7 or 203.0.113.0/24).` }, { status: 400 });
  const k = newApiKey();
  const { data, error } = await admin.from("api_keys").insert({ company_id: ctx.companyId, name: body.name, prefix: k.prefix, key_hash: k.hash, scopes: [...new Set(body.scopes)], created_by: ctx.userId, allowed_ips: ips.length ? ips : null }).select("id").single();
  if (error || !data) {
    console.error(`[api-keys] create failed company=${ctx.companyId}: ${error?.message}`);
    return NextResponse.json({ error: "Couldn't make the key." }, { status: 500 });
  }
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "api_key.create", objectType: "api_key", objectId: String(data.id), meta: { name: body.name, scopes: body.scopes, trusted_addresses: ips.length } });
  return NextResponse.json({ id: String(data.id), key: k.key });
}
