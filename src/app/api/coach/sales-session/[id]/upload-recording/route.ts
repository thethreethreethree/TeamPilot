import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createAdminClient } from "@/lib/supabase/admin";
import { callerCompanyId } from "@/lib/api/callerCompanyId";
import { rateLimit } from "@/lib/api/rateLimit";
import { getSession, getSessionTranscript, hasCanonicalTranscript, ALREADY_HAS_TRANSCRIPT } from "@/lib/data/salesCoach";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import {
  buildStoragePath,
  uploadAssetBytes,
  getAssetObjectInfo,
  downloadAssetBytes,
  recordingMaxBytes,
  ASSETS_BUCKET,
  isMintedFilePath,
  EXECUTABLE_EXTENSIONS,
} from "@/lib/storage/assets";
import { transcribeUploadedAudio } from "@/lib/coach/v5/transcribeUpload";
import { recordSessionFailure } from "@/lib/coach/remote/session/failures";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { AUDIO_REMOVED_LINE, isAudioRemovedRefusal } from "@/lib/coach/v5/audioRemovedMark";

/** Distinct speakers + a sample line each, for the one-tap "which voice is you?" UI.
 *  Shared by both entry points (multipart upload + direct-to-storage finalize) so their
 *  response shape can't drift. */
/*
 * `startSeconds` IS CARRIED BACK, and used to be dropped here.
 * transcribeWithDiarization already computes each segment's offset into the audio from the
 * provider's per-word timestamps; this function typed it away, so label-transcript had
 * nothing to write into `spoken_at`, so the pace ("speed") skill read "not enough sessions
 * yet" forever for every UPLOADED recording — web and native app alike. The client echoes it
 * back with the speaker choice; see lib/coach/v5/segmentTiming.ts.
 */
function buildSpeakerResponse(
  segments: Array<{ speakerId: string; text: string; start?: number; end?: number }>
) {
  const speakerIds = Array.from(new Set(segments.map((s) => s.speakerId)));
  const speakers = speakerIds.map((sid) => ({
    speakerId: sid,
    sample: segments.find((s) => s.speakerId === sid)?.text.slice(0, 140) ?? "",
  }));
  return {
    segments: segments.map((s, i) => ({
      speakerId: s.speakerId,
      text: s.text,
      seq: i,
      // Seconds into the audio. Omitted, never zeroed: a 0 would claim the turn
      // opened the call, and label-transcript treats an absent offset as unknown.
      ...(typeof s.start === "number" && Number.isFinite(s.start)
        ? { startSeconds: s.start }
        : {}),
      // And when it ended (RSS Phase 2), echoed back the same way.
      ...(typeof s.end === "number" && Number.isFinite(s.end) ? { endSeconds: s.end } : {}),
    })),
    speakers,
  };
}

/**
 * POST /api/coach/sales-session/[id]/upload-recording (Live Sales Coach S1a)
 *
 * The agent uploads the full call recording. We:
 *   1. persist the audio (immutable asset, §1.1) to the assets bucket
 *      and stamp coaching_sessions.audio_asset_url,
 *   2. run batch Scribe with diarization (2 speakers),
 *   3. RETURN the diarized segments (speaker_0/speaker_1) + a sample
 *      line per speaker so the agent can one-tap which one is them.
 *
 * We do NOT append the transcript here — segments are append-only and
 * the schema's speaker is agent|customer|unknown, so the labeled
 * transcript is appended by /label-transcript after the tap.
 *
 * UNTESTED: the live ElevenLabs diarization call (needs a real key +
 * recording).
 */
// This route awaits an in-path BATCH TRANSCRIPTION of a full call recording
// (transcribeWithDiarization below) — materially longer than an LLM completion, so
// it gets the longest budget rather than the 60 used on generation routes. Diarizing
// a multi-minute recording can take well past a minute; on Vercel's ~10-15s default
// this route would time out for ANY real recording (the earlier maxDuration sweep
// missed it). NOTE (founder): the effective ceiling is plan-dependent — Hobby clamps
// to 60s, Pro honors up to 300s. If long recordings still time out, that's the plan
// tier, not the code; the alternative is moving transcription to a background job.
export const maxDuration = 300;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "sales-session-upload",
    windowMs: 60_000,
    max: 10,
  });
  if (limited) return limited;

  const { id } = await context.params;
  // ONE substitution: the client. A mobile caller's client carries their own
  // JWT, so auth.getUser(), the profiles read and the RLS-scoped getSession
  // below behave exactly as they do for a cookie caller — no second auth path
  // and no duplicated ownership rule. A web request gets the cookie client as
  // before, so nothing about the existing behaviour changes.
  const scoped = callerScopedDb(req);
  const supabase = scoped ?? (await createClient());
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const companyId = await callerCompanyId(supabase, auth.user.id);
  if (!companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }
  // RLS-scoped read authorizes access to this session.
  const session = await getSession(id, scoped ?? undefined);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }

  // INV19: getSession is COMPANY-scoped, not owner-scoped. Attaching a recording writes to —
  // and the response returns — the call's content, so gate it to the session's OWNER or a Sales
  // Coach MANAGER; a colleague sharing the company must not attach/pull another rep's call.
  // Mirrors /retranscribe's owner gate; applied to BOTH entry points below (multipart + JSON).
  const { data: profileRow, error: profileRowErr } = await supabase
    .from("profiles")
    .select("role, sales_coach_role, status")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileRowErr) throw new Error(`[coach/sales-session/[id]/upload-recording] caller profile read failed: ${profileRowErr.message}`);
  // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
  // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
  const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;
  const isManager = isSalesCoachManager({
    role: (profile?.role as string | null) ?? null,
    sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
    company_id: null,
  });
  if (session.agentId !== auth.user.id && !isManager) {
    return NextResponse.json(
      { error: "You can only upload a recording to your own sessions." },
      { status: 403 }
    );
  }
  // A call whose recording was deleted or erased takes no recording again (0610/0612, supervisor round 67). The database
  // refuses the pointer too (0612), so a deletion landing after this check is still caught below. A finalize's bytes are
  // already in storage, so it is refused further down, once the path is known to be this call's upload, and the bytes
  // are deleted with it (cross-exam round 68).
  const isFinalize = (req.headers.get("content-type") ?? "").includes("application/json");
  if (session.audioRemovedAt && !isFinalize) return NextResponse.json({ error: AUDIO_REMOVED_LINE, removed: true }, { status: 410 });

  // ── Direct-to-storage finalize (JSON branch) ────────────────────────────────
  // The browser already PUT the bytes straight to Storage via a signed target
  // (/upload-recording/sign), bypassing the ~4.5 MB Vercel serverless body limit that
  // killed real phone recordings on the multipart path below. Here we get only the
  // { storagePath } and transcribe FROM storage (same work as /retranscribe).
  if (isFinalize) {
    const body = (await readJsonObject(req).catch(() => null)) as
      | { storagePath?: string; persistOnly?: boolean }
      | null;
    // persistOnly (2026-08-12): the LIVE-coaching path calls this on Stop just to SAVE the recorded audio to
    // storage (stamp audio_asset_url) WITHOUT transcribing — so a call whose live transcript failed to capture
    // is never lost and can always be re-transcribed. The transcription (which returns speaker segments for the
    // one-tap label) still happens on demand via the recovery flow. Without this, a failed live capture had its
    // audio only in browser memory, lost the moment the page navigated to After-Pitch (founder-reported
    // "sessions constantly failing to record", tester = first client).
    const persistOnly = body?.persistOnly === true;
    const storagePath =
      typeof body?.storagePath === "string" ? body.storagePath.trim() : "";
    if (!storagePath) {
      return NextResponse.json(
        { error: "Missing 'storagePath' — upload via the signed URL first." },
        { status: 400 }
      );
    }
    // SECURITY (audit 2026-08-11): storagePath is UNTRUSTED caller input, and getAssetObjectInfo +
    // downloadAssetBytes below use the ADMIN client (RLS bypass) — downloadAssetBytes's own contract is
    // "never pass a storagePath derived from unvalidated caller input." buildStoragePath mints
    // "<companyId>/<yyyy>/<mm>/<uuid>.ext", so a legitimate path for THIS caller starts with their own
    // companyId. Require that prefix so a finalize can't be pointed at ANOTHER company's object — closes
    // cross-company by CONSTRUCTION (no reliance on the random uuid being unguessable, the
    // "safe-only-because-downstream" trap). Same-company is further bounded by getSession's owner-or-manager RLS.
    if (!storagePath.startsWith(`${companyId}/`)) {
      return NextResponse.json(
        { error: "That recording doesn't belong to your company." },
        { status: 403 }
      );
    }
    // Same-company is NOT bounded by the session check above (outside review 2026-12-14): it authorizes THIS session,
    // not the object named. A rep could name a colleague's recording ({co}/{session}/recording.webm) or file, stamp it
    // as their own call's audio, play it back and have it transcribed into their call — and erasing their own call
    // would then delete the colleague's file. So the path must be one /upload-recording/sign mints
    // (buildStoragePath's shape), and no other call or file may already hold it.
    if (!isMintedFilePath(storagePath, companyId)) {
      return NextResponse.json({ error: "That isn't an upload made for this call. Please upload again." }, { status: 403 });
    }
    {
      const admin = createAdminClient();
      // Every column that can hold an upload's path, the same list as rss_unreferenced_uploads (0299), so a finalize on
      // a removed call never deletes bytes a door pitch, a meeting-prep document or a C.A.R.E attachment still uses
      // (cross-exam round 69).
      const contains = `%${storagePath}%`;
      const checks = await Promise.all([
        admin.from("coaching_sessions").select("id").eq("company_id", companyId).eq("audio_asset_url", `${ASSETS_BUCKET}/${storagePath}`).neq("id", id).limit(1),
        admin.from("files").select("id").eq("company_id", companyId).eq("storage_path", storagePath).limit(1),
        admin.from("coaching_retranscribe_cache").select("audio_asset_url").eq("company_id", companyId).like("audio_asset_url", contains).neq("session_id", id).limit(1),
        admin.from("care_rcd_media").select("id").eq("company_id", companyId).like("storage_path", contains).limit(1),
        admin.from("meeting_prep_documents").select("id").eq("company_id", companyId).like("storage_path", contains).limit(1),
        admin.from("pitch_scores").select("id").eq("company_id", companyId).like("audio_url", contains).limit(1),
        admin.from("pitches").select("id").eq("company_id", companyId).like("audio_path", contains).limit(1),
      ]);
      const failed = checks.find((c) => c.error);
      if (failed) {
        console.error(`[upload-recording] path check failed session=${id}: ${failed.error?.message}`);
        return NextResponse.json({ error: "Couldn't check the upload. Try again." }, { status: 503 });
      }
      if (checks.some((c) => (c.data ?? []).length > 0)) {
        return NextResponse.json({ error: "That isn't an upload made for this call. Please upload again." }, { status: 403 });
      }
      // A minted upload of this company that nothing else holds: the one the browser just stored for this call.
      if (session.audioRemovedAt) return refusedAfterRemoval(admin, id, storagePath);
    }
    // The client-claimed size/type is untrusted — read the REAL object from storage.
    const info = await getAssetObjectInfo(storagePath);
    if (!info) {
      return NextResponse.json(
        {
          error:
            "The uploaded recording wasn't found in storage — please try the upload again.",
        },
        { status: 404 }
      );
    }
    if (info.sizeBytes === 0) {
      return NextResponse.json({ error: "Empty recording." }, { status: 400 });
    }
    if (info.sizeBytes > recordingMaxBytes(session.context)) {
      // RSS Phase 1: the closed reason, so a phone/video session shows "File too large" (door: no-op).
      await recordSessionFailure({ sessionId: id, companyId, context: session.context, reason: "TOO_LARGE", detail: `${info.sizeBytes} bytes` });
      return NextResponse.json(
        {
          error: `Recording too large (max ${Math.floor(
            recordingMaxBytes(session.context) / 1024 / 1024
          )}MB).`,
        },
        { status: 413 }
      );
    }
    // A voice memo picked from the Files app can arrive with an empty or generic
    // content-type; the sign step already blocked executable extensions before the
    // object existed, so treat empty/octet-stream as audio and only reject a clearly
    // non-media type.
    const storedType = info.contentType ?? "";
    if (
      storedType &&
      storedType !== "application/octet-stream" &&
      !storedType.startsWith("audio/") &&
      !storedType.startsWith("video/")
    ) {
      return NextResponse.json(
        { error: "Please upload an audio (or video) recording." },
        { status: 400 }
      );
    }

    // Stamp the pointer FIRST (recovery contract: the audio survives a transcription
    // failure, so the rep can re-transcribe from storage — same ordering as the
    // multipart branch). Service-role write scoped to the company (defense-in-depth).
    const admin = createAdminClient();
    const { error: pointerErr } = await admin
      .from("coaching_sessions")
      .update({ audio_asset_url: `${ASSETS_BUCKET}/${storagePath}` })
      .eq("id", id)
      .eq("company_id", companyId);
    // Review 2026-12-14: this write was unchecked, so a failure answered audioSaved while the call pointed at nothing —
    // and the orphan-upload sweep deletes an unreferenced upload after its grace period. Fail so the client retries.
    if (pointerErr) {
      if (isAudioRemovedRefusal(pointerErr)) return refusedAfterRemoval(admin, id, storagePath);
      console.error(`[upload-recording] pointer write failed session=${id}: ${pointerErr.message}`);
      return NextResponse.json({ error: "Couldn't save the recording right now — please try again in a moment." }, { status: 500 });
    }

    // persistOnly: the audio is now safely in storage + pointed to by the session. Done — no transcription
    // (the live path already tried live STT; recovery re-transcribes on demand). This is the "never lose the
    // audio" guarantee: even if everything downstream fails, the recording survives for re-transcribe.
    if (persistOnly) {
      return NextResponse.json({ ok: true, audioSaved: true, persisted: true });
    }

    // Pre-Zoom review 2026-12-01: the audio is saved; transcribe only if the call has no rep lines yet (the one rule
    // label-transcript uses) — never pay for a transcript the label step would refuse.
    if (hasCanonicalTranscript(await getSessionTranscript(id, scoped ?? undefined))) {
      return NextResponse.json({ error: ALREADY_HAS_TRANSCRIPT, alreadyHasTranscript: true, audioSaved: true }, { status: 409 });
    }
    // Download the bytes we just confirmed exist, then diarize.
    const dl = await downloadAssetBytes({ storagePath });
    if (!dl.ok || !dl.bytes) {
      console.error(
        `[upload-recording] json download failed session=${id}: ${dl.error ?? "no bytes"}`
      );
      return NextResponse.json(
        {
          error:
            "Couldn't read the uploaded recording right now — your audio is saved, so please try again in a moment.",
          audioSaved: true,
        },
        { status: 502 }
      );
    }
    const tj = await transcribeUploadedAudio({ companyId, sessionId: id, context: session.context, startedAt: session?.startedAt, audio: dl.bytes, mimeType: dl.contentType || storedType || "audio/webm", logTag: "upload-recording json" });
    if (!tj.ok) {
      return NextResponse.json(
        {
          error:
            "Couldn't process the recording right now — your audio is saved, so please try again in a moment.",
          audioSaved: true,
        },
        { status: 502 }
      );
    }
    return NextResponse.json(buildSpeakerResponse(tj.segments));
  }

  // ── Multipart branch (legacy / small-file fallback) ─────────────────────────
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing audio file." }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "Empty audio file." }, { status: 400 });
  }
  if (file.size > recordingMaxBytes(session.context)) {
    await recordSessionFailure({ sessionId: id, companyId, context: session.context, reason: "TOO_LARGE", detail: `${file.size} bytes` });
    return NextResponse.json(
      { error: `Recording too large (max ${Math.floor(recordingMaxBytes(session.context) / 1024 / 1024)}MB).` },
      { status: 413 }
    );
  }
  const mimeType = file.type || "audio/webm";
  if (!mimeType.startsWith("audio/") && !mimeType.startsWith("video/")) {
    return NextResponse.json(
      { error: "Please upload an audio (or video) recording." },
      { status: 400 }
    );
  }
  // Defense-in-depth: this route can't use validateUploadCandidate (its
  // BLOCKED_EXTENSIONS list rejects .webm/.mp4, which are legitimate recording
  // formats). But the browser-supplied MIME above is spoofable — an executable
  // uploaded as Content-Type: audio/webm would pass the prefix check. Refuse a
  // dangerous executable EXTENSION regardless, while still allowing media exts.
  const lowerName = (file.name || "").toLowerCase();
  if (EXECUTABLE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    return NextResponse.json(
      { error: "That file type isn't allowed." },
      { status: 400 }
    );
  }

  const arrayBuf = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);

  // 1. Persist the audio (immutable asset).
  const storagePath = buildStoragePath({
    companyId,
    fileId: randomUUID(),
    originalFilename: file.name || "recording.webm",
  });
  const up = await uploadAssetBytes({ storagePath, bytes, contentType: mimeType });
  if (!up.ok) {
    // Log the raw storage error server-side; return a GENERIC message (audit F6 / CWE-209 — don't echo the
    // backend exception string to the client, matching the transcription branches below).
    console.error(`[upload-recording] storage write failed session=${id}: ${up.error ?? "unknown"}`);
    return NextResponse.json(
      { error: "Couldn't save the recording right now — please try again in a moment." },
      { status: 500 }
    );
  }
  const admin = createAdminClient();
  // Defense-in-depth: this admin (service-role) write bypasses RLS, so scope it to the
  // caller's company as well as the session id. The getSession() read above already proved
  // the caller has access to this session within their company, so today .eq("id") alone
  // targets exactly the right row — but pinning company_id keeps this write tenant-safe on
  // its own, matching the sibling save-recording route, so a future change to how getSession
  // scopes access can't turn this into a cross-tenant write.
  const { error: pointerErr } = await admin
    .from("coaching_sessions")
    .update({ audio_asset_url: `${ASSETS_BUCKET}/${storagePath}` })
    .eq("id", id)
    .eq("company_id", companyId);
  // Review 2026-12-14: unchecked, a failure went on to transcribe a call that points at no audio, and the orphan-upload
  // sweep later deletes the unreferenced file. Fail so the client retries.
  if (pointerErr) {
    if (isAudioRemovedRefusal(pointerErr)) return refusedAfterRemoval(admin, id, storagePath);
    console.error(`[upload-recording] pointer write failed session=${id}: ${pointerErr.message}`);
    return NextResponse.json({ error: "Couldn't save the recording right now — please try again in a moment." }, { status: 500 });
  }

  // 2. Batch diarization, the real length, and the words saved as `unknown` (transcribeUpload.ts).
  // Pre-Zoom review 2026-12-01: the audio is saved; transcribe only if the call has no rep lines yet (the one rule
  // label-transcript uses) — never pay for a transcript the label step would refuse.
  if (hasCanonicalTranscript(await getSessionTranscript(id, scoped ?? undefined))) {
    return NextResponse.json({ error: ALREADY_HAS_TRANSCRIPT, alreadyHasTranscript: true, audioSaved: true }, { status: 409 });
  }
  const tm = await transcribeUploadedAudio({ companyId, sessionId: id, context: session.context, startedAt: session?.startedAt, audio: Buffer.from(bytes), mimeType, logTag: "upload-recording" });
  if (!tm.ok) {
    return NextResponse.json(
      {
        // Rep-facing: plain + actionable, no jargon. The server log carries the real cause (usually the
        // ElevenLabs STT key/plan — same root as the live "Token mint failed"). The audio IS saved, so retry works.
        error:
          "Couldn't process the recording right now — your audio is saved, so please try again in a moment.",
        audioSaved: true,
      },
      { status: 502 }
    );
  }
  // 3. Distinct speakers + a sample line each, for the one-tap UI.
  return NextResponse.json(buildSpeakerResponse(tm.segments));
}

/**
 * The call's recording was removed while this upload ran (0612 refused the pointer; supervisor round 67): the file just
 * stored is deleted too, so the erased or deleted audio is not left in storage with nothing pointing at it.
 */
async function refusedAfterRemoval(admin: ReturnType<typeof createAdminClient>, id: string, storagePath: string) {
  const { error } = await admin.storage.from(ASSETS_BUCKET).remove([storagePath]);
  if (error) console.error(`[upload-recording] refused upload not removed session=${id}: ${error.message}`);
  return NextResponse.json({ error: AUDIO_REMOVED_LINE, removed: true }, { status: 410 });
}
