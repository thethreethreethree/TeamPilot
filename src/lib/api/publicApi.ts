import "server-only";
import { ipAllowed, requestIp } from "./ipAllow";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { bearerToken } from "@/lib/api/callerScopedDb";

/**
 * The public read API (Engage plan E3, 0378; Gong M31). A company admin makes a key; an outside tool sends it as
 * `Authorization: Bearer els_…`. Only the key's SHA-256 is stored, so a stolen database never yields a working key.
 * Limits as Gong's (F31.6): 3 requests a second and 10,000 a day per key; over them, 429 with Retry-After.
 * Every request is recorded (api_usage) for the usage report.
 */
export const API_PER_SECOND = 3;
export const API_PER_DAY = 10_000;

export function newApiKey(): { key: string; prefix: string; hash: string } {
  const key = `els_${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, 10), hash: hashApiKey(key) };
}
export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export type ApiCaller = { keyId: string; companyId: string; createdBy: string; scopes: string[] };

/** The key on a request, checked: a live key with `scope`, inside its limits. Returns the caller or the response to send. */
export async function authenticateApiKey(req: Request, scope: "read" | "mcp" | "upload" | "flows" | "meetings" | "activities", route: string): Promise<ApiCaller | NextResponse> {
  const key = bearerToken(req);
  if (!/^els_[A-Za-z0-9_-]{40,}$/.test(key)) return NextResponse.json({ error: "Send a valid API key as 'Authorization: Bearer els_…'." }, { status: 401 });
  const admin = createAdminClient();
  const { data, error } = await admin.from("api_keys").select("id, company_id, created_by, scopes, revoked_at, allowed_ips").eq("key_hash", hashApiKey(key)).maybeSingle();
  if (error) return NextResponse.json({ error: "The API is unavailable. Try again." }, { status: 503 });
  if (!data || data.revoked_at) return NextResponse.json({ error: "That API key isn't valid." }, { status: 401 });
  // A key lives only while the person who made it is still an active member of that company (outside review
  // 2026-12-14): removing an admin from the team now stops their keys too. A role change alone keeps the key working,
  // as documented; the audit-log route adds its own admin check on top.
  const { data: maker, error: mErr } = await admin.from("profiles").select("status").eq("company_id", data.company_id).eq("id", data.created_by).maybeSingle();
  if (mErr) return NextResponse.json({ error: "The API is unavailable. Try again." }, { status: 503 });
  if (!maker || maker.status !== "active") return NextResponse.json({ error: "That API key isn't valid." }, { status: 401 });
  const scopes = (data.scopes as string[]) ?? [];
  const caller = { keyId: String(data.id), companyId: String(data.company_id), createdBy: String(data.created_by), scopes };
  // Throttled first (review 2026-11-28): a leaked key from an untrusted address can't flood the record either.
  if (!underPerSecond(caller.keyId)) {
    await recordApiUsage(caller, route, 429);
    return NextResponse.json({ error: `At most ${API_PER_SECOND} requests a second per key.` }, { status: 429, headers: { "Retry-After": "1" } });
  }
  // 0393 (E15; Gong F33.10): a key with trusted addresses works only from them — checked before the scope, so a caller
  // elsewhere learns nothing about what the key may do. Refused and recorded (the usage report shows the attempts); a
  // refusal doesn't count toward the daily limit, so it can't lock out the real integration.
  if (!ipAllowed(requestIp(req), (data.allowed_ips as string[] | null) ?? null)) {
    await recordApiUsage(caller, route, 403);
    return NextResponse.json({ error: "This key can't be used from this address." }, { status: 403 });
  }
  if (!scopes.includes(scope)) return NextResponse.json({ error: `That key can't use the ${scope === "mcp" ? "MCP server" : scope === "upload" ? "call upload" : scope === "flows" ? "flows API" : scope === "meetings" ? "meetings API" : scope === "activities" ? "activities API" : "read API"}.` }, { status: 403 });
  const { count, error: cErr } = await admin.from("api_usage").select("id", { count: "exact", head: true }).eq("company_id", caller.companyId).eq("key_id", caller.keyId).neq("status", 403).neq("status", 429).gte("at", new Date(Date.now() - 86_400_000).toISOString());
  if (cErr) return NextResponse.json({ error: "The API is unavailable. Try again." }, { status: 503 });
  // Neither an address refusal (403) nor a per-second throttle (429) counts toward the day (review 2026-12-14): a client
  // over the per-second limit would otherwise lock its key for a day after serving fewer than half its requests.
  if ((count ?? 0) >= API_PER_DAY) {
    return NextResponse.json({ error: `This key has made ${API_PER_DAY.toLocaleString("en-US")} requests in the last 24 hours.` }, { status: 429, headers: { "Retry-After": "3600" } });
  }
  return caller;
}

/**
 * Per key, per second, on this server instance (the shared rateLimit keys by the caller's address; an API key is the
 * caller here). The daily limit above is counted in the database, so it holds across instances.
 */
const recent = new Map<string, number[]>();
export function underPerSecond(keyId: string, now = Date.now()): boolean {
  const xs = (recent.get(keyId) ?? []).filter((t) => now - t < 1000);
  if (xs.length >= API_PER_SECOND) {
    recent.set(keyId, xs);
    return false;
  }
  xs.push(now);
  recent.set(keyId, xs);
  if (recent.size > 5000) for (const [k, v] of recent) if (!v.some((t) => now - t < 1000)) recent.delete(k);
  return true;
}

/** One request on the record. A failed write is logged, never fatal: the answer has already been decided. */
export async function recordApiUsage(caller: ApiCaller, route: string, status: number): Promise<void> {
  const { error } = await createAdminClient().from("api_usage").insert({ key_id: caller.keyId, company_id: caller.companyId, route: route.slice(0, 80), status });
  if (error) console.error(`[api] usage not recorded key=${caller.keyId}: ${error.message}`);
}

/** Past this a page is answered empty-range, not sent to the database as an absurd offset (review 2026-12-14). */
export const API_MAX_PAGE = 100_000;
/** ?limit (1–100, default 50) and ?page (0 to API_MAX_PAGE) for a list endpoint. */
export function paging(url: URL): { from: number; to: number; limit: number; page: number } {
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get("limit"))) || 50));
  const page = Math.min(API_MAX_PAGE, Math.max(0, Math.floor(Number(url.searchParams.get("page")) || 0)));
  return { from: page * limit, to: page * limit + limit - 1, limit, page };
}

/** Nobody a hide exempts: every call with an active hide is left out of what leaves through the API. */
export const OUTSIDE_READER = "00000000-0000-0000-0000-000000000000";
