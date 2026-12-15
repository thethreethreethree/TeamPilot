import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { OUTSIDE_READER } from "@/lib/api/publicApi";
import { hashShareToken, sharingEnabled, SHARING_OFF_MESSAGE, TOKEN_RE } from "@/lib/coach/remote/shareLinks";
import { readSharedCall } from "@/lib/coach/remote/sharedCall";
import { readJsonObject } from "@/lib/api/readJsonObject";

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
  const body = (await readJsonObject(req).catch(() => ({}))) as { token?: unknown; expect?: unknown; refresh?: unknown };
  const token = String(body.token ?? "");
  if (!TOKEN_RE.test(token)) return GONE();
  const admin = createAdminClient();
  const { data: link, error } = await admin.from("call_share_links").select("id, company_id, session_id, kind, start_ms, end_ms, expires_at, revoked_at").eq("token_hash", hashShareToken(token)).maybeSingle();
  if (error) return RETRY();
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= Date.now()) return GONE();
  // The page says which kind it is (review 2026-11-30): a link opened as a player (or the reverse) answers without a
  // read and without counting an open.
  if ((body.expect === "player" || body.expect === "link") && (link.kind === "player" ? "player" : "link") !== body.expect) {
    return GONE(body.expect === "player" ? "This link isn't a player." : "This link is a player: it only plays inside a page.");
  }
  const companyId = String(link.company_id);
  const sessionId = String(link.session_id);
  try {
    if ((await hiddenFrom(admin, [sessionId], OUTSIDE_READER)).has(sessionId)) return GONE();
  } catch {
    return RETRY();
  }
  const clip = link.start_ms === null ? null : { startMs: Number(link.start_ms), endMs: Number(link.end_ms) };
  const player = link.kind === "player";
  const read = await readSharedCall(admin, companyId, sessionId, clip, { lines: !player });
  if (!read.ok) return read.reason === "retry" ? RETRY() : GONE();
  // A player link (0405) is the recording only; a link is the lines (and the recording when allowed).
  if (player && !read.value.audioUrl) return GONE("There's nothing to play on this link.");
  // Erased words, or nothing in the clip: nothing to show, said plainly.
  if (!player && !read.value.lines.length) return GONE("There's nothing to show on this link.");
  // A refresh (a fresh signed recording for a page left open past ten minutes) isn't a new open.
  if (body.refresh !== true) {
    const { error: vErr } = await admin.from("call_share_views").insert({ link_id: link.id, company_id: companyId });
    if (vErr) console.error(`[share] view not counted link=${link.id}: ${vErr.message}`);
  }
  // A player carries the recording and nothing else — no name, no date (review 2026-11-30: the label leaked).
  return reply(player ? { audioUrl: read.value.audioUrl, player: true } : { ...read.value, player: false });
}
