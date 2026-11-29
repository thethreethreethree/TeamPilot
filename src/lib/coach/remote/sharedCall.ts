import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadLines } from "@/lib/coach/remote/followThrough";
import { activeTrims, type TrimRow } from "@/lib/coach/remote/trim";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { assetUrlToStoragePath, signAssetUrl } from "@/lib/storage/assets";
import { shareAudio, sharedLines } from "@/lib/coach/remote/shareLinks";

/**
 * What a call shows outside its own page (RSS Phase 10/10b; Gong F9.11, F9.14) — a customer share link, a player-only
 * embed, the internal embed. ONE reading of the call for all three (§2.2): its lines minus active trims (a clip's by
 * time), and the recording, signed for ten minutes, only for a whole call with no active trims (the file holds what a
 * trim removed and can't be cut). The CALLER has already decided the viewer may see this call and that it isn't
 * hidden. Service role, pinned to the call's company.
 */
export type SharedCall = {
  call: { label: string | null; startedAt: string };
  clip: { startMs: number; endMs: number } | null;
  audioUrl: string | null;
  lines: Array<{ speaker: "rep" | "customer" | "unknown"; text: string; atMs: number | null }>;
};
export type SharedCallRead = { ok: true; value: SharedCall } | { ok: false; reason: "gone" | "retry" };

export async function readSharedCall(
  admin: SupabaseClient,
  companyId: string,
  sessionId: string,
  clip: { startMs: number; endMs: number } | null,
  /** lines: false reads the recording's state only (review 2026-11-30: a player check needn't load the transcript). */
  opts: { lines?: boolean } = {},
): Promise<SharedCallRead> {
  const { data: s, error: sErr } = await admin.from("coaching_sessions").select("id, client_label, started_at, audio_started_at, audio_asset_url").eq("company_id", companyId).eq("id", sessionId).maybeSingle();
  if (sErr) return { ok: false, reason: "retry" };
  if (!s) return { ok: false, reason: "gone" };
  const wantLines = opts.lines !== false;
  const [loaded, trims] = await Promise.all([
    wantLines ? loadLines(admin, sessionId, audioBaseIso(s.started_at as string, s.audio_started_at as string | null) ?? (s.started_at as string)) : Promise.resolve({ lines: [] }),
    admin.from("recording_trims").select("id, start_ms, end_ms").eq("company_id", companyId).eq("session_id", sessionId),
  ]);
  if (!loaded || trims.error) return { ok: false, reason: "retry" };
  const trimIds = ((trims.data ?? []) as Array<{ id: string }>).map((t) => String(t.id));
  const { data: restores, error: rErr } = trimIds.length ? await admin.from("recording_trim_restores").select("trim_id").eq("company_id", companyId).in("trim_id", trimIds) : { data: [], error: null };
  if (rErr) return { ok: false, reason: "retry" };
  const live = activeTrims((trims.data ?? []) as TrimRow[], ((restores ?? []) as Array<{ trim_id: string }>).map((r) => String(r.trim_id)));
  const lines = sharedLines(loaded.lines, live, clip);
  const path = shareAudio(clip, live) ? assetUrlToStoragePath(s.audio_asset_url as string | null) : null;
  const audioUrl = path ? await signAssetUrl({ storagePath: path, expiresInSeconds: 600 }) : null;
  // A recording that should play but couldn't be signed is a failure to retry, never "no recording" (review 2026-11-30).
  if (path && !audioUrl) return { ok: false, reason: "retry" };
  return {
    ok: true,
    value: {
      call: { label: (s.client_label as string | null) ?? null, startedAt: s.started_at as string },
      clip,
      audioUrl,
      lines: lines.map((l) => ({ speaker: l.speaker === "agent" || l.speaker === "rep" ? "rep" : l.speaker === "customer" ? "customer" : "unknown", text: l.text, atMs: l.atMs })),
    },
  };
}

/** Whether a whole call can be played outside its page: it has a recording and no active trims. For making a player link. */
export async function callPlayable(admin: SupabaseClient, companyId: string, sessionId: string): Promise<boolean | null> {
  const r = await readSharedCall(admin, companyId, sessionId, null, { lines: false });
  if (!r.ok) return r.reason === "retry" ? null : false;
  return r.value.audioUrl !== null;
}
