import { NextRequest, NextResponse, after } from "next/server";
import { isUuid } from "@/lib/api/isUuid";
import { loadLines } from "@/lib/coach/remote/followThrough";
import { sharedLines } from "@/lib/coach/remote/shareLinks";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { createAdminClient } from "@/lib/supabase/admin";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { activeGrant } from "@/lib/coach/remote/callGrants";
import { assetUrlToStoragePath, signAssetUrl } from "@/lib/storage/assets";
import { activeTrims, type TrimRow } from "@/lib/coach/remote/trim";
import { playableAsset } from "@/lib/coach/remote/trimmedAudio";
import { makeMissingCopies } from "@/lib/coach/remote/trimmedAudioRender";

/** A missing silenced copy is made after the answer (ffmpeg, traced in next.config.ts). */
export const maxDuration = 300;

/**
 * GET /api/coach/remote/shared/[id] — the read-only view of ONE call for someone an admin granted access to (0336, F3.8).
 * Only with an ACTIVE grant for this viewer in this company (activeGrant); otherwise 404 — the call's existence is not
 * confirmed. Returns the call's label, date and rep, the current transcript, the Highlights (key points, next steps),
 * the signed audio and the trimmed ranges to skip. Every open is audited (call.view_granted). Service role, every
 * statement pinned to the company — no RLS policy on the call's own tables is widened.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "shared-call", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const admin = createAdminClient();
  let grant;
  try {
    grant = await activeGrant(admin, ctx.companyId, id, ctx.userId);
  } catch (e) {
    console.error(`[shared-call] grant read failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't open the call." }, { status: 500 });
  }
  if (!grant) return NextResponse.json({ error: "You don't have access to this call." }, { status: 404 });
  // A call hidden by a company phrase (0337), or made private by its rep (0418), stays hidden from a grantee too: only
  // its rep and admins can read it.
  try {
    if ((await hiddenFrom(admin, [id], ctx.userId)).has(id)) return NextResponse.json({ error: "This call is hidden — by a company rule, or its rep made it private." }, { status: 404 });
  } catch (e) {
    console.error(`[shared-call] hidden check failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't open the call." }, { status: 500 });
  }

  const [sess, brief, trims] = await Promise.all([
    admin.from("coaching_sessions").select("id, agent_id, client_label, started_at, audio_started_at, audio_asset_url").eq("id", id).eq("company_id", ctx.companyId).maybeSingle(),
    admin.from("remote_call_briefs").select("key_points, next_steps, transcript_version").eq("session_id", id).eq("company_id", ctx.companyId).order("transcript_version", { ascending: false }).limit(1),
    admin.from("recording_trims").select("id, start_ms, end_ms").eq("session_id", id).eq("company_id", ctx.companyId),
  ]);
  const trimIds = ((trims.data ?? []) as Array<{ id: string }>).map((t) => String(t.id));
  const restores = trimIds.length
    ? await admin.from("recording_trim_restores").select("trim_id").eq("company_id", ctx.companyId).in("trim_id", trimIds)
    : { data: [], error: null };
  const failed = [sess, brief, trims, restores].find((r) => r.error);
  if (failed?.error || !sess.data) {
    console.error(`[shared-call] read failed session=${id}: ${failed?.error?.message ?? "no session"}`);
    return NextResponse.json({ error: "Couldn't open the call." }, { status: 500 });
  }
  const s = sess.data as { agent_id: string; client_label: string | null; started_at: string; audio_started_at: string | null; audio_asset_url: string | null };
  // Every line, timed on the audio clock (paged inside loadLines), so the words inside an active trim are left out —
  // the same rule as a customer share link and the library (review 2026-12-20: a grantee read what a manager cut).
  const loaded = await loadLines(admin, id, audioBaseIso(s.started_at, s.audio_started_at) ?? s.started_at);
  if (!loaded) {
    console.error(`[shared-call] transcript read failed session=${id}`);
    return NextResponse.json({ error: "Couldn't open the call." }, { status: 500 });
  }
  const { data: rep } = await admin.from("profiles").select("full_name").eq("id", s.agent_id).eq("company_id", ctx.companyId).maybeSingle();
  // Phase 15b: who shared it — an admin's grant or a colleague's share read the same; the page names them.
  const { data: by } = await admin.from("profiles").select("full_name").eq("id", grant.grantedBy).eq("company_id", ctx.companyId).maybeSingle();
  // Review 2026-12-13: a call with active trims is handed only its silenced copy (trimmedAudio.ts) — the raw file's link
  // could be copied or downloaded past the player's skip — or no audio until the call's own page has made the copy.
  const active = activeTrims((trims.data ?? []) as TrimRow[], ((restores.data ?? []) as Array<{ trim_id: string }>).map((r) => String(r.trim_id)));
  const lines = sharedLines(loaded.lines, active, null);
  // A highlight rests on one line (its seq); one resting on a trimmed line would repeat what was cut, so it is left out.
  const kept = new Set(lines.map((l) => l.seq));
  const cut = new Set(loaded.lines.filter((l) => !kept.has(l.seq)).map((l) => l.seq));
  const shown = (items: Array<{ text: string; seq?: number }> | null | undefined) => (items ?? []).filter((k) => typeof k.seq !== "number" || !cut.has(k.seq)).map((k) => k.text);
  const path = assetUrlToStoragePath(await playableAsset({ companyId: ctx.companyId, sessionId: id, audioAssetUrl: s.audio_asset_url, active }));
  const audioUrl = path ? await signAssetUrl({ storagePath: path, expiresInSeconds: 3600 }) : null;
  // Not made yet: make it after answering, so the next open plays it (the colleague may not be able to open the call).
  const sourcePath = assetUrlToStoragePath(s.audio_asset_url);
  if (active.length && !audioUrl && sourcePath) after(() => makeMissingCopies([{ companyId: ctx.companyId, sessionId: id, sourcePath, active }]));
  const b = ((brief.data ?? []) as Array<{ key_points: Array<{ text: string; seq?: number }>; next_steps: Array<{ text: string; seq?: number }> }>)[0];
  await recordAudit(admin, { companyId: ctx.companyId, actorId: ctx.userId, action: "call.view_granted", objectType: "coaching_session", objectId: id, meta: { grantId: grant.id } });
  return NextResponse.json({
    call: { label: s.client_label, startedAt: s.started_at, repName: (rep?.full_name as string | null) ?? null },
    reason: grant.reason,
    sharedBy: (by?.full_name as string | null) ?? null,
    audioUrl,
    trims: active.map((t) => ({ startMs: t.start_ms, endMs: t.end_ms })),
    audioPreparing: active.length > 0 && !audioUrl && !!sourcePath,
    transcript: lines.map((x) => ({ speaker: x.speaker, text: x.text, seq: x.seq })),
    highlights: b ? { keyPoints: shown(b.key_points), nextSteps: shown(b.next_steps) } : null,
  });
}
