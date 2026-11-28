import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { OUTSIDE_READER } from "@/lib/api/publicApi";
import { loadLines } from "@/lib/coach/remote/followThrough";
import { activeTrims, type TrimRow } from "@/lib/coach/remote/trim";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { assetUrlToStoragePath, signAssetUrl } from "@/lib/storage/assets";
import { hashShareToken, shareAudio, sharedLines, sharingEnabled, SHARING_OFF_MESSAGE, TOKEN_RE } from "@/lib/coach/remote/shareLinks";

/**
 * POST /api/share { token } — what a customer share link shows, signed out (RSS Phase 10, 0399; Gong F9.11, F9.12).
 * Nothing while sharing is switched off (D11), for an unknown, expired or revoked link, or a call that now has an active
 * hide — each a plain refusal, the call's existence not confirmed. Otherwise: the call's label and date, the shared
 * lines (the clip's, never a trimmed one) and — for a whole call with no active trims — the recording, signed for ten
 * minutes (so a revoke or a new trim reaches it soon). Each open is counted (call_share_views: when, nothing about who). No claim about notice or consent (D11).
 * The token comes in the body, not the path (review 2026-11-29), so it never lands in a request log; responses are
 * never cached or indexed.
 */
const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });
const GONE = (msg = "This link isn't available.") => reply({ error: msg }, 410);
const RETRY = () => reply({ error: "Couldn't open the link. Try again." }, 503);

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "share-open", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  if (!sharingEnabled()) return GONE(SHARING_OFF_MESSAGE);
  const token = String(((await req.json().catch(() => ({}))) as { token?: unknown }).token ?? "");
  if (!TOKEN_RE.test(token)) return GONE();
  const admin = createAdminClient();
  const { data: link, error } = await admin.from("call_share_links").select("id, company_id, session_id, start_ms, end_ms, expires_at, revoked_at").eq("token_hash", hashShareToken(token)).maybeSingle();
  if (error) return RETRY();
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= Date.now()) return GONE();
  const companyId = String(link.company_id);
  const sessionId = String(link.session_id);
  try {
    if ((await hiddenFrom(admin, [sessionId], OUTSIDE_READER)).has(sessionId)) return GONE();
  } catch {
    return RETRY();
  }
  const { data: s, error: sErr } = await admin.from("coaching_sessions").select("id, client_label, started_at, audio_started_at, audio_asset_url").eq("company_id", companyId).eq("id", sessionId).maybeSingle();
  if (sErr) return RETRY();
  if (!s) return GONE();
  const [loaded, trims] = await Promise.all([
    loadLines(admin, sessionId, audioBaseIso(s.started_at as string, s.audio_started_at as string | null) ?? (s.started_at as string)),
    admin.from("recording_trims").select("id, start_ms, end_ms").eq("company_id", companyId).eq("session_id", sessionId),
  ]);
  if (!loaded || trims.error) return RETRY();
  const trimIds = ((trims.data ?? []) as Array<{ id: string }>).map((t) => String(t.id));
  const { data: restores, error: rErr } = trimIds.length ? await admin.from("recording_trim_restores").select("trim_id").eq("company_id", companyId).in("trim_id", trimIds) : { data: [], error: null };
  if (rErr) return RETRY();
  const live = activeTrims((trims.data ?? []) as TrimRow[], ((restores ?? []) as Array<{ trim_id: string }>).map((r) => String(r.trim_id)));
  const clip = link.start_ms === null ? null : { startMs: Number(link.start_ms), endMs: Number(link.end_ms) };
  const lines = sharedLines(loaded.lines, live, clip);
  // Erased words, or nothing in the clip: nothing to show, said plainly.
  if (!lines.length) return GONE("There's nothing to show on this link.");
  const path = shareAudio(clip, live) ? assetUrlToStoragePath(s.audio_asset_url as string | null) : null;
  const audioUrl = path ? await signAssetUrl({ storagePath: path, expiresInSeconds: 600 }) : null;
  const { error: vErr } = await admin.from("call_share_views").insert({ link_id: link.id, company_id: companyId });
  if (vErr) console.error(`[share] view not counted link=${link.id}: ${vErr.message}`);
  return reply({
    call: { label: s.client_label, startedAt: s.started_at },
    clip,
    audioUrl,
    lines: lines.map((l) => ({ speaker: l.speaker === "agent" || l.speaker === "rep" ? "rep" : l.speaker === "customer" ? "customer" : "unknown", text: l.text, atMs: l.atMs })),
  });
}
