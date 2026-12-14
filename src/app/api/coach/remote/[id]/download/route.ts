import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { recordAudit } from "@/lib/audit/recordAudit";
import { getSession, getSessionTranscript } from "@/lib/data/salesCoach";
import { assetUrlToStoragePath, signAssetUrl } from "@/lib/storage/assets";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { activeTrims, type TrimRow } from "@/lib/coach/remote/trim";
import { clipFilename, ffmpegArgs, overlapsTrim, parseClipRange } from "@/lib/coach/remote/clipDownload";
import { cutClip } from "@/lib/audio/cutClip";

/** A clip is cut by ffmpeg on this route (cutClip's own limit is 50 s). */
export const maxDuration = 60;

/**
 * GET /api/coach/remote/[id]/download?kind=audio|transcript|clip — a manager downloads one call (RSS Phase 5, F9.15;
 * docs/rss/docs/05-ROUTES.md). Managers only, through the same access as every manager action on a call: the call is
 * opened with the CALLER's client (RLS + the reporting tree), it must be in their company, and treeAllowsRep must
 * allow the rep. Every download is written to the audit log ("session.download").
 *
 * TRIMS ARE A PRIVACY PROMISE. The transcript comes from coaching_transcript_segments_current, which already hides
 * trimmed lines. The audio FILE still holds them (the player skips them), so a call with an active trim is not
 * downloadable as audio — handing out the raw file would hand out what a manager trimmed away.
 *
 * kind=clip&start=<ms>&end=<ms> (Gong F9.13; founder picker 2026-12-07): one stretch of the call, cut to MP3 here with
 * the bundled ffmpeg so the browser never fetches the whole recording. Refused when it overlaps an active trim — the
 * same promise, narrowed to the part being handed out (clipDownload.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-download", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Managers only." }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not a call id." }, { status: 400 });
  const kind = req.nextUrl.searchParams.get("kind");
  if (kind !== "audio" && kind !== "transcript" && kind !== "clip") return NextResponse.json({ error: "kind must be audio, transcript or clip." }, { status: 400 });
  const range = kind === "clip" ? parseClipRange(req.nextUrl.searchParams.get("start"), req.nextUrl.searchParams.get("end"), null) : null;
  if (range && "error" in range) return NextResponse.json({ error: range.error }, { status: 400 });

  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session || session.companyId !== mgr.companyId) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });
  // A failed tree check is not "not on your team" (review 2026-12-14): the checked form, and a 503 to retry.
  const inTree = await treeAllowsRepChecked(req, session.agentId);
  if (inTree === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
  if (!inTree) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });

  const name = (session.clientLabel ?? "call").replace(/[^\w.-]+/g, "_").slice(0, 60) || "call";
  const day = session.startedAt.slice(0, 10);

  if (kind === "transcript") {
    // The current version, trims already removed (the view), read as the caller.
    const lines = await getSessionTranscript(id, db);
    if (lines.length === 0) return NextResponse.json({ error: "This call has no transcript yet." }, { status: 404 });
    const base = Date.parse(audioBaseIso(session.startedAt, session.audioStartedAt) ?? session.startedAt);
    const who = (s: string) => (s === "agent" ? "Rep" : s === "customer" ? "Customer" : "Unclear");
    const text = lines
      .map((l) => {
        const at = l.spokenAt && Number.isFinite(base) ? `[${mmss(Date.parse(l.spokenAt) - base)}] ` : "";
        return `${at}${who(l.speaker)}: ${l.text}`;
      })
      .join("\n");
    await recordAudit(createAdminClient(), { companyId: mgr.companyId, actorId: mgr.userId, action: "session.download", objectType: "coaching_session", objectId: id, meta: { kind } });
    return new NextResponse(`${session.clientLabel ?? "Call"} — ${day}\n\n${text}\n`, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}-${day}-transcript.txt"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const path = assetUrlToStoragePath(session.audioAssetUrl);
  if (!path) return NextResponse.json({ error: "This call has no recording to download." }, { status: 404 });
  const admin = createAdminClient();
  const { data: trims, error: tErr } = await admin.from("recording_trims").select("id, start_ms, end_ms, created_at, trimmed_by").eq("company_id", mgr.companyId).eq("session_id", id);
  if (tErr) {
    console.error(`[download] trim read failed session=${id}: ${tErr.message}`);
    return NextResponse.json({ error: "Couldn't check this call's trims, so nothing was downloaded." }, { status: 500 });
  }
  const trimRows = (trims ?? []) as TrimRow[];
  let restoredIds: string[] = [];
  if (trimRows.length > 0) {
    const { data: restored, error: rErr } = await admin.from("recording_trim_restores").select("trim_id").eq("company_id", mgr.companyId).in("trim_id", trimRows.map((t) => String(t.id)));
    if (rErr) {
      console.error(`[download] restore read failed session=${id}: ${rErr.message}`);
      return NextResponse.json({ error: "Couldn't check this call's trims, so nothing was downloaded." }, { status: 500 });
    }
    restoredIds = ((restored ?? []) as Array<{ trim_id: string }>).map((r) => String(r.trim_id));
  }
  // The trims still in force — activeTrims, the rule the player and the trim route use.
  const active = activeTrims(trimRows, restoredIds);
  if (range) {
    if (overlapsTrim(range, active)) {
      return NextResponse.json({ error: "This clip includes a trimmed section, so it can't be downloaded. Move the clip clear of it." }, { status: 409 });
    }
  } else if (active.length > 0) {
    return NextResponse.json(
      { error: "This call has trimmed sections, so its audio can't be downloaded whole. The transcript download leaves them out." },
      { status: 409 },
    );
  }
  const url = await signAssetUrl({ storagePath: path, expiresInSeconds: 120 });
  if (!url) return NextResponse.json({ error: "Couldn't prepare the download." }, { status: 502 });
  if (range) {
    let mp3: Buffer;
    try {
      mp3 = await cutClip(ffmpegArgs(url, range));
    } catch (e) {
      console.error(`[download] clip cut failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't cut this clip. Check it is inside the recording, then try again." }, { status: 502 });
    }
    await recordAudit(admin, { companyId: mgr.companyId, actorId: mgr.userId, action: "session.download", objectType: "coaching_session", objectId: id, meta: { kind, startMs: range.startMs, endMs: range.endMs } });
    return new NextResponse(new Uint8Array(mp3), {
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(mp3.length),
        "Content-Disposition": `attachment; filename="${clipFilename(name, day, range)}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  await recordAudit(admin, { companyId: mgr.companyId, actorId: mgr.userId, action: "session.download", objectType: "coaching_session", objectId: id, meta: { kind } });
  // ?json=1 → the link as JSON, so the panel can show a refusal's reason in place instead of a raw error page.
  if (req.nextUrl.searchParams.get("json") === "1") return NextResponse.json({ url });
  return NextResponse.redirect(url, 302);
}
