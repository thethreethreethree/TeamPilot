"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mic, Square, DoorClosed, DoorOpen, Check, ClipboardList, Sparkles, ChevronRight } from "lucide-react";
import {
  transition,
  type DoorLogState,
  type PitchOutcome,
} from "@/lib/coach/doorlog/stateMachine";
import { computeLocalSalesDate, deviceTimeZone } from "@/lib/coach/doorlog/salesDay";
import { createClient } from "@/lib/supabase/client";
import { isRetryableStatus, needsSessionRefresh, failReasonFor } from "@/lib/coach/doorlog/saveRetry";
import { useDoorRecorder, type CaptureDiag } from "./useDoorRecorder";
import { holdForRecording, type ReleaseHold } from "@/lib/recordingHold";
import { isCaptureViable } from "@/lib/coach/captureDiag";

// Online-only send. The client offline queue (IndexedDB + auto-drain) is WITHHELD for now — founder
// 2026-08-18: withhold the offline system until its build plan/structure is set, and until then keep it
// hidden and non-interfering. The dormant module is preserved at @/lib/coach/doorlog/offlineQueue for
// re-enable. Writes go straight to the server; server-side dedupe on clientKnockId keeps an accidental
// re-send idempotent, and the SERVER-side pitch-processing pipeline (worker/cron) is unaffected.
const DOOR_LOG_URL = "/api/coach/sales-session/door-log";
const DOOR_LOG_DIAG_URL = "/api/coach/sales-session/door-log/capture-diag";
const AUDIO_BUCKET = "assets-v1";

/**
 * Door Log — the field UI (Macro Mode Tab 1). Optimised for taps-per-door: two thumb-zone actions,
 * a near-empty RECORDING screen with the sound bar, 4 outcome buttons, one prefilled name field.
 * Stop → next door in ≤2 taps, zero waiting (upload/STT/analysis are all fire-and-forget on the server).
 */

const OUTCOME_LABELS: Record<PitchOutcome, string> = {
  sold: "Sold",
  go_back: "Go Back",
  non_decision_maker: "Non-Decision Maker",
  not_interested: "Not Interested",
};
const OUTCOME_ORDER: PitchOutcome[] = ["sold", "go_back", "non_decision_maker", "not_interested"];

type Kpi = { doorsKnocked: number; sold: number; goBacks: number; notInterested: number };

/** How long the quiet undo stays on screen. The server accepts an undo for 60 minutes (0267); this is only
 *  how long it is OFFERED, which is what keeps it quiet. */
export const UNDO_MS = 5000;

function defaultPitchName(): string {
  const d = new Date();
  const day = d.toLocaleDateString(undefined, { weekday: "short" });
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }).toLowerCase();
  return `${day} ${time}`;
}

// Honest failure copy (founder 2026-08-21, honesty thesis): a failed save must NOT blame the rep's connection when
// the cause is server-side. Only a genuine network throw (the client couldn't reach us at all) mentions
// the signal; a server response (expired token already refreshed-and-retried, a 5xx, a 4xx) is "on our end".
type SaveFailReason = "network" | "server";
// Why a pitch was saved as an outcome-only knock — so the honest heads-up doesn't misattribute the cause.
//   "no_capture"    — the mic recorded nothing (blob null AND no chunks): truly no audio to review.
//   "upload_failed" — the rep DID record, but the recording couldn't be saved this time (e.g. weak signal on a
//                     long call): NOT "no audio". Founder 2026-08-22 (audit M1): the old copy said "recorded no
//                     audio" for an upload failure, which reads to the rep as "the app didn't record" — a lie.
type DropReason = "no_capture" | "upload_failed";
function audioDroppedMessage(reason: DropReason): string {
  return reason === "upload_failed"
    ? "Saved the outcome — but the recording couldn't be saved this time (weak signal). The sale is logged."
    : "Saved the outcome — but no audio was recorded, so there's nothing to review.";
}
// Copy tells the rep what to DO, and tells the truth: this is an online-only surface with no client retry
// queue, so the banner is a dismiss affordance — it must not promise a "retry" that doesn't exist (the old
// "tap to retry" copy was false: tapping only dismissed, and the recording was already gone). Re-logging the
// door is the real recovery. A server drop is never blamed on the rep's connection (honesty thesis, §3.4).
function saveFailMessage(what: string, reason: SaveFailReason): string {
  return reason === "network"
    ? `${what} didn't save — check your signal and re-log this door.`
    : `${what} didn't save on our end — please re-log this door.`;
}

export function DoorLog() {
  const [state, setState] = useState<DoorLogState>("idle");
  const [kpi, setKpi] = useState<Kpi | null>(null);
  // "View last pitch result" (founder 2026-08-24): after a rep ends a session (saves a real recorded pitch), the
  // Door Log returns to IDLE while the result processes async onto the separate Pitch Performance page. This
  // OPTIONAL affordance appears in IDLE after such a save — a static link to the `/report-card/latest` redirect
  // (server-side → that pitch's after-pitch detail), one tap vs tab → list → find. Set only on a real pitch save
  // (not a knock / dropped-audio — no result to view). A plain Link (no useRouter) so it can't break the field
  // flow and adds no navigation-hook dependency to the Door Log render tests.
  const [justSavedPitch, setJustSavedPitch] = useState(false);
  const [name, setName] = useState("");
  const [pickedOutcome, setPickedOutcome] = useState<PitchOutcome>("sold");
  // `chunksUploaded` = how many ~15s chunks reached storage DURING recording (the durable path); `recordingId`
  // keys them for the server stitch. Audio is present when EITHER a clean-Stop blob exists OR ≥1 chunk landed —
  // so a recording that stopped early (phone-lock) but streamed chunks is still saved, not dropped.
  const [recorded, setRecorded] = useState<{
    blob: Blob | null;
    durationMs: number;
    chunksUploaded: number;
    seq0Uploaded: boolean;
    recordingId: string | null;
    diag: CaptureDiag;
  } | null>(null);
  // Minted at Record-tap, read at Save (a ref so the async chunk uploads + save never see a stale closure).
  const recordingIdRef = useRef<string | null>(null);
  // Cross-exam round 68: the recorder gives its hold back at Stop, but the pitch's audio is then only in this page
  // until its save lands (naming, then sendPitch). This hold keeps the automatic update from reloading over it, from
  // Stop until the save settles or the recording is dropped.
  const saveHoldRef = useRef<ReleaseHold | null>(null);
  const releaseSaveHold = useCallback(() => {
    saveHoldRef.current?.({ announce: false });
    saveHoldRef.current = null;
  }, []);
  useEffect(() => () => releaseSaveHold(), [releaseSaveHold]);
  const [busy, setBusy] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  // No-mic path (founder 2026-08-21): true while the rep is tagging an outcome they DIDN'T record (mic
  // unavailable / "Log Pitch"). The OUTCOME screen is shared with the recording flow, so this flag routes
  // the pick to a plain knock (no naming, no pitch row) instead of the naming→save recording path.
  const [noRecord, setNoRecord] = useState(false);
  // Online-only: a failed send has no client retry (offline queue withheld), so it MUST be visible — a
  // silently-dropped knock/pitch that still advances the flow would read as success (the honesty thesis:
  // never dress a failure as a saved result). Set on a failed send, cleared when the next send starts.
  const [sendError, setSendError] = useState<string | null>(null);
  // A non-error, honest heads-up (amber, not red): the outcome DID save, but something benign happened worth
  // telling the rep — e.g. capture yielded no audio, so the pitch was logged as an outcome-only knock with
  // nothing to review. Distinct from sendError so a successful-but-partial save never renders as a red failure
  // (dressing a save as a failure is as dishonest as dressing a failure as a save — INV22, both directions).
  const [notice, setNotice] = useState<string | null>(null);
  /**
   * THE QUIET UNDO (0267; founder 2026-09-29: "a quiet 'undo' for a few seconds").
   *
   * REV 1 removed "Undo last" on 2026-09-11, which left a mis-tapped door — a "Sold" pressed in a hurry
   * between houses — permanent. After a knock-only log is CONFIRMED by the server, a small "Undo" shows for
   * UNDO_MS and then goes. Tapping it APPENDS an undo (the knock itself is never edited, §3.1); every count
   * reads door_knocks_live, so the door stops counting everywhere at once.
   *
   * Only knock-only logs offer it. A recorded pitch has uploaded audio by the time it is logged — that is no
   * longer a mis-tap, and undoing its knock would leave its pitch in the report card with nothing behind it.
   */
  const [undoable, setUndoable] = useState<{ id: string; label: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recorder = useDoorRecorder();

  const tz = deviceTimeZone();
  const localDate = computeLocalSalesDate(new Date(), tz);
  const supabase = useMemo(() => createClient(), []);

  // Push pitch audio direct to storage via a signed upload target.
  const uploadCb = useCallback(
    (bucket: string, path: string, token: string, blob: Blob) =>
      supabase.storage
        .from(bucket)
        .uploadToSignedUrl(path, token, blob)
        .then((r) => !r.error)
        .catch(() => false),
    [supabase]
  );

  // POST a door-log write with in-session resilience (founder 2026-08-21, offline queue stays withheld):
  //  • 401 → the auth token expired/rotated mid field-session (the common "our end" drop for a rep who's
  //    been knocking for hours on solid signal — NOT their connection). Refresh the session, retry once.
  //  • 5xx / network throw → transient blip; back off and retry a couple of times.
  //  • 400/403 → not retryable (bad body / no company); fail fast.
  // No IndexedDB persistence — this only survives a hiccup while the app is open, by design. Returns
  // whether the server ultimately accepted it, and (on failure) whether the last failure was network or
  // server, so the caller can show an HONEST message that doesn't misattribute a server drop to the rep.
  const postDoorLog = useCallback(
    async (body: Record<string, unknown>): Promise<{ ok: boolean; failReason: SaveFailReason }> => {
      const attempt = async (): Promise<{ ok: boolean; status: number }> => {
        try {
          const r = await fetch(DOOR_LOG_URL, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
            // keepalive (audit M2): "zero-waiting" returns to idle the instant this fire-and-forget POST is in
            // flight, so a rep walking to the next door / backgrounding the PWA would abandon it and lose the
            // pitch (or knock) record. keepalive lets the browser finish the request across the page's unload.
            // Safe here: these bodies are tiny (kind/outcome/name/recordingId) — far under the 64KB keepalive cap
            // (the audio itself already streamed as live chunks, not through this POST).
            keepalive: true,
          });
          return { ok: r.ok, status: r.status };
        } catch {
          return { ok: false, status: 0 }; // couldn't reach us at all — genuine network
        }
      };
      let res = await attempt();
      if (res.ok) return { ok: true, failReason: "server" };
      if (needsSessionRefresh(res.status)) {
        try {
          await supabase.auth.refreshSession();
        } catch {
          /* refresh failed → fall through to the retry loop, then an honest failure */
        }
        res = await attempt();
        if (res.ok) return { ok: true, failReason: "server" };
      }
      for (let i = 0; i < 2 && isRetryableStatus(res.status); i++) {
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
        res = await attempt();
        if (res.ok) return { ok: true, failReason: "server" };
      }
      return { ok: false, failReason: failReasonFor(res.status) };
    },
    [supabase]
  );

  // Send a pitch: sign an upload target, push the audio, then POST the pitch with its storagePath.
  //
  // CRITICAL (founder 2026-08-22, "didn't save on our end"): a pitch IS its recording. When there is NO
  // usable audio — capture produced no blob (the recorder seams from the capture crisis: mid-call recorder
  // recreation, mobile lock, zero chunks) OR the sign/upload failed — we must NOT send an audio-less pitch.
  // The old code omitted `storagePath` on a null blob; the server's PitchBody REQUIRES it, so the POST 400'd
  // and the ENTIRE pitch — the sale, the outcome, the door — was rejected. The rep saw "didn't save on our
  // end" and lost the disposition, not just the (nonexistent) recording. The fix: when there's no audio,
  // preserve what actually matters by logging the DISPOSITION as a KNOCK (drives the KPI + records the
  // outcome exactly like the no-mic path). `audioDropped: true` lets the caller tell the rep honestly that
  // this one recorded no audio — without a red "failed" banner, because the outcome DID save.
  const sendPitch = useCallback(
    async (
      base: { outcome: PitchOutcome; name: string; durationMs: number | null; clientKnockId: string },
      audio: { blob: Blob | null; recordingId: string | null; chunksUploaded: number; seq0Uploaded: boolean }
    ): Promise<{ ok: boolean; failReason: SaveFailReason; audioDropped: boolean; dropReason?: DropReason }> => {
      // PRIMARY durability path (founder 2026-08-22): the recorder uploaded ~15s chunks DURING recording, so the
      // audio is already in storage. The pitch just references it by recordingId and the server stitches it —
      // NO large final upload (the long-recording upload failure this fix kills), and a recording that stopped
      // early (phone-lock) still keeps whatever streamed.
      //
      // seq0Uploaded gate (audit 2026-08-27): the server stitch needs a CONTIGUOUS run from seq 0 (the header). If
      // seq 0 was lost but later chunks uploaded, the stitch is unbuildable → "no audio" — yet the clean-Stop blob
      // DOES contain the header. So only take the recordingId path when seq 0 actually landed; otherwise fall
      // through to the whole-blob upload below (which has the header) instead of discarding a valid recording.
      if (audio.chunksUploaded > 0 && audio.seq0Uploaded && audio.recordingId) {
        const r = await postDoorLog({
          kind: "pitch",
          outcome: base.outcome,
          localDate,
          name: base.name,
          durationMs: base.durationMs,
          clientKnockId: base.clientKnockId,
          recordingId: audio.recordingId,
        });
        return { ...r, audioDropped: false };
      }
      // FALLBACK: no chunk reached storage (chunk endpoint unavailable). Try the single-blob upload; if there is
      // no usable audio at all, preserve the DISPOSITION as a knock so the sale is never lost to an audio hiccup.
      let storagePath = "";
      if (audio.blob) {
        const signOnce = () =>
          fetch(DOOR_LOG_URL, {
            method: "POST",
            headers: { "content-type": "application/json" },
            // Send the blob's actual type so the stored file gets the right extension (iOS records mp4, not webm).
            body: JSON.stringify({ kind: "sign", mimeType: audio.blob?.type || undefined }),
          }).catch(() => null);
        let signRes = await signOnce();
        if (signRes && needsSessionRefresh(signRes.status)) {
          try {
            await supabase.auth.refreshSession();
          } catch {
            /* refresh failed → audio stays best-effort; the outcome still saves via the knock fallback */
          }
          signRes = await signOnce();
        }
        if (signRes?.ok) {
          // A sign answer cut off mid-body (2026-12-24) is a failed sign, not a throw: before, it threw past the knock
          // fallback below, so the sale was never logged and nothing said so (the rep was already at the next door).
          const signed = (await signRes.json().catch(() => null)) as { storagePath?: unknown; token?: unknown } | null;
          const sp = typeof signed?.storagePath === "string" ? signed.storagePath : "";
          const token = typeof signed?.token === "string" ? signed.token : "";
          if (sp && token && (await uploadCb(AUDIO_BUCKET, sp, token, audio.blob))) storagePath = sp;
        }
      }
      if (!storagePath) {
        const r = await postDoorLog({
          kind: "knock",
          outcome: base.outcome,
          localDate,
          clientKnockId: base.clientKnockId,
        });
        // Honest cause: if a blob existed (or chunks were attempted) the rep DID record and the UPLOAD failed;
        // only a truly empty capture is "no audio" (audit M1).
        const dropReason: DropReason = audio.blob || audio.chunksUploaded > 0 ? "upload_failed" : "no_capture";
        return { ...r, audioDropped: true, dropReason };
      }
      const r = await postDoorLog({
        kind: "pitch",
        outcome: base.outcome,
        localDate,
        name: base.name,
        durationMs: base.durationMs,
        clientKnockId: base.clientKnockId,
        storagePath,
      });
      return { ...r, audioDropped: false };
    },
    [uploadCb, postDoorLog, supabase, localDate]
  );

  const loadKpi = useCallback(async () => {
    try {
      const res = await fetch(`/api/coach/sales-session/door-log?date=${localDate}`);
      if (res.ok) setKpi(await res.json());
    } catch {
      /* KPI strip is best-effort; the flow never blocks on it */
    }
  }, [localDate]);

  useEffect(() => {
    void recorder.arm().then((ok) => setMicDenied(!ok));
    void loadKpi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When a door completes and we return to IDLE (between doors, nothing recording), signal a SAFE moment to
  // apply a pending app update. An actively-knocking rep never goes idle long enough for VersionWatcher's 90s
  // auto-update and keeps the app foregrounded, so a deploy can sit unreceived for hours — the reason the
  // recording fixes weren't reaching the field (founder 2026-08-22). VersionWatcher listens for this and reloads
  // ONLY if stale (its recording-guard + once-per-commit loop-guard still apply, so it never interrupts a pitch).
  const prevStateRef = useRef<DoorLogState>("idle");
  useEffect(() => {
    if (prevStateRef.current !== "idle" && state === "idle" && typeof window !== "undefined") {
      window.dispatchEvent(new Event("elostate:safe-to-update"));
    }
    prevStateRef.current = state;
  }, [state]);

  const newId = () =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.round(performance.now())}`;

  const offerUndo = useCallback((id: string, label: string) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoable({ id, label });
    undoTimer.current = setTimeout(() => setUndoable((u) => (u?.id === id ? null : u)), UNDO_MS);
  }, []);
  useEffect(() => () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }, []);

  const undoLast = useCallback(async () => {
    const u = undoable;
    if (!u) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoable(null);
    setSendError(null);
    setNotice(null);
    const r = await postDoorLog({ kind: "undo", clientKnockId: u.id });
    // Say what happened either way: a failed undo must not look like a successful one, or the rep believes a
    // door is gone that is still counted.
    if (r.ok) setNotice(`Undone — that ${u.label} no longer counts.`);
    else setSendError(`Couldn't undo that ${u.label}. It is still counted.`);
    void loadKpi();
  }, [undoable, postDoorLog, loadKpi]);

  const noAnswer = useCallback(() => {
    const id = newId();
    setSendError(null);
    setNotice(null);
    void postDoorLog({ kind: "knock", outcome: "no_answer", localDate, clientKnockId: id }).then((r) => {
      if (!r.ok) setSendError(saveFailMessage("That knock", r.failReason));
      else offerUndo(id, "No Answer");
      void loadKpi(); // re-fetches the true count, correcting the optimistic bump on a failed send
    });
    setKpi((k) => (k ? { ...k, doorsKnocked: k.doorsKnocked + 1 } : k));
    setState((s) => transition(s, { type: "NO_ANSWER" }));
  }, [localDate, postDoorLog, loadKpi, offerUndo]);

  // "Not Home / No Answer" from the OUTCOME screen (founder feedback 2026-08-22): a rep who started recording
  // expecting contact — and nobody came out — was forced to tag a false Sold / Go-Back / Not-Interested at
  // Stop. This logs a No-Answer knock and DISCARDS the recording (there was no pitch), returning home. Works
  // for both the recorded flow (drop the audio) and the no-mic flow. Mirrors noAnswer(), from a later state.
  const notHome = useCallback(() => {
    const id = newId();
    setSendError(null);
    setNotice(null);
    void postDoorLog({ kind: "knock", outcome: "no_answer", localDate, clientKnockId: id }).then((r) => {
      if (!r.ok) setSendError(saveFailMessage("That knock", r.failReason));
      else offerUndo(id, "No Answer");
      void loadKpi();
    });
    setKpi((k) => (k ? { ...k, doorsKnocked: k.doorsKnocked + 1 } : k));
    setRecorded(null);
    releaseSaveHold();
    setNoRecord(false);
    setState((s) => transition(s, { type: "NO_ANSWER" }));
  }, [localDate, postDoorLog, loadKpi, offerUndo, releaseSaveHold]);

  // No-mic path (founder 2026-08-21): jump straight to the OUTCOME screen without recording, so a rep
  // whose mic is unavailable can still log Sold / Go-Back / Not-Interested — previously they could log
  // ONLY No-Answer. The outcome is logged as a knock (below); no audio, no pitch row, no analysis.
  const logPitchNoRecord = useCallback(() => {
    setSendError(null);
    setNoRecord(true);
    setState((s) => transition(s, { type: "LOG_OUTCOME" }));
  }, []);

  // Log a pitch OUTCOME as a knock (drives the KPI strip exactly like a recorded pitch's knock does), then
  // return to IDLE with no naming step. The shared tail for every path that has a disposition but NO recording
  // to save: the no-mic "Log Pitch" flow, and a recorded flow whose capture yielded no audio. `audioDropped`
  // shows the honest amber "no audio to review" note (the rep EXPECTED a recording); the no-mic path omits it
  // (the rep chose to log without recording, so there's nothing to flag).
  const logKnockOutcome = useCallback(
    (outcome: PitchOutcome, opts?: { audioDropped?: boolean }) => {
      const id = newId();
      setSendError(null);
      setNotice(null);
      void postDoorLog({ kind: "knock", outcome, localDate, clientKnockId: id }).then((r) => {
        if (!r.ok) setSendError(saveFailMessage("That pitch", r.failReason));
        else {
          offerUndo(id, OUTCOME_LABELS[outcome]);
          // This path is reached only when NO audio was captured at all (no blob + no chunks) — a true no_capture.
          if (opts?.audioDropped) setNotice(audioDroppedMessage("no_capture"));
        }
        void loadKpi();
      });
      setKpi((k) => (k ? { ...k, doorsKnocked: k.doorsKnocked + 1 } : k));
      setRecorded(null);
      releaseSaveHold();
      setNoRecord(false);
      setState("idle");
    },
    [localDate, postDoorLog, loadKpi, offerUndo, releaseSaveHold]
  );

  const recordPitch = useCallback(async () => {
    // recorder.start() returns false when the mic is denied/unavailable. Honor it: DON'T enter a fake
    // RECORDING screen that captures nothing and then saves a silent, no-audio pitch (an error dressed as a
    // success). Surface the reason and stay on the idle screen so the rep can fix mic access or log No Answer.
    // Mint the recordingId that keys this recording's incremental chunk uploads (durability, founder 2026-08-22).
    const rid = newId();
    recordingIdRef.current = rid;
    const ok = await recorder.start(rid);
    if (!ok) {
      setMicDenied(true);
      setSendError("Can't record — turn on mic access for this site, then tap Record Pitch again.");
      return;
    }
    setSendError(null);
    setState((s) => transition(s, { type: "RECORD_PITCH" }));
  }, [recorder]);

  const stopRecord = useCallback(async () => {
    // Taken before the recorder gives its own back, so there is no moment with neither held.
    saveHoldRef.current?.({ announce: false });
    saveHoldRef.current = holdForRecording();
    const result = await recorder.stop();
    setRecorded({ ...result, recordingId: recordingIdRef.current });
    setState((s) => transition(s, { type: "STOP_RECORD" }));
  }, [recorder]);

  // Report the GROUND-TRUTH reason a recorded pitch produced no audio (founder 2026-08-23). Fire-and-forget +
  // keepalive so it lands even as the rep moves on. This is what ends the guess-cycle: instead of assuming why
  // capture failed, the recorder's own observations (mic track ended/muted, recorder error, tab hidden, wake-lock
  // denied, mimeType, duration, UA) are recorded per occurrence and queryable.
  const reportCaptureFailure = useCallback((diag: CaptureDiag) => {
    try {
      void fetch(DOOR_LOG_DIAG_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ localDate, diag }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* diagnostics are best-effort — never let them affect the rep's flow */
    }
  }, [localDate]);

  const pickOutcome = useCallback(
    (outcome: PitchOutcome) => {
      // No-mic path: log the outcome directly as a knock and go home — skip naming (nothing was recorded).
      if (noRecord) {
        logKnockOutcome(outcome);
        return;
      }
      // Recorded flow but NO USABLE audio — no durable chunk reached storage AND the clean-Stop blob is empty (a
      // truthy-but-tiny stub captured only container overhead, no media). Skip the pointless naming step and
      // preserve the disposition as a knock with an honest note, instead of creating a doomed pitch that fails
      // downstream as a misleading "corrupted." Blob EXISTENCE ≠ blob HAS-AUDIO — the 2026-08-25 detection hole: a
      // 5-byte iOS stub passed `!!recorded.blob` and became a pitch that died at STT. isCaptureViable closes it on
      // BYTE VOLUME (capturedBytes — the diag's real "was there audio" signal), NOT chunk count: iOS streams a
      // 5-byte stub as "1 chunk", so the old chunksUploaded>0 gate let stubs through and ~24% of pitches died at
      // STT "corrupted" (2026-08-28). capturedBytes is authoritative here; blob/chunk are the fallback.
      const hasAudio = isCaptureViable({
        blobSize: recorded?.blob?.size ?? null,
        chunksUploaded: recorded?.chunksUploaded ?? 0,
        capturedBytes: recorded?.diag?.capturedBytes ?? null,
      });
      if (!hasAudio) {
        // Report WHY capture produced nothing so the real cause is on the record, not assumed.
        if (recorded?.diag) reportCaptureFailure(recorded.diag);
        logKnockOutcome(outcome, { audioDropped: true });
        return;
      }
      setPickedOutcome(outcome);
      setName(defaultPitchName());
      setState((s) => transition(s, { type: "PICK_OUTCOME", outcome }));
    },
    [noRecord, recorded, logKnockOutcome, reportCaptureFailure]
  );

  const save = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setSendError(null);
    setNotice(null);
    const id = newId();
    const hold = saveHoldRef.current; // given back once this save settles, not when the screen moves on
    saveHoldRef.current = null;
    // Fire-and-forget the upload + POST so the rep returns to IDLE immediately (zero waiting). Online-only:
    // there is no client retry (offline queue withheld); server dedupe on clientKnockId still prevents dups.
    // sendPitch NEVER loses the outcome: no usable audio → it logs the disposition as a knock and reports
    // audioDropped, so a capture hiccup shows an honest amber heads-up, not a red "didn't save" that drops
    // the sale (founder 2026-08-22). A true server refusal still surfaces the red failure banner.
    void sendPitch(
      {
        outcome: pickedOutcome,
        name: name.trim() || defaultPitchName(),
        durationMs: recorded?.durationMs ?? null,
        clientKnockId: id,
      },
      {
        blob: recorded?.blob ?? null,
        recordingId: recorded?.recordingId ?? null,
        chunksUploaded: recorded?.chunksUploaded ?? 0,
        seq0Uploaded: recorded?.seq0Uploaded ?? false,
      }
    ).catch(
      // Anything sendPitch did not expect still says the pitch did not save, never silence (2026-12-24).
      (): { ok: boolean; failReason: SaveFailReason; audioDropped: boolean; dropReason?: DropReason } => ({ ok: false, failReason: "server", audioDropped: false }),
    ).then((r) => {
      if (!r.ok) setSendError(saveFailMessage("Your last pitch", r.failReason));
      else if (r.audioDropped) setNotice(audioDroppedMessage(r.dropReason ?? "no_capture"));
      // A real recorded pitch saved (not a knock / dropped-audio) → offer the "View last pitch result" affordance
      // in IDLE. The result itself processes async; the button just opens that pitch's report-card detail.
      else setJustSavedPitch(true);
      void loadKpi();
    }).finally(() => hold?.({ announce: false }));
    setKpi((k) => (k ? { ...k, doorsKnocked: k.doorsKnocked + 1 } : k));
    setRecorded(null);
    setName("");
    setBusy(false);
    setState((s) => transition(s, { type: "SAVE" }));
  }, [busy, pickedOutcome, name, recorded, sendPitch, loadKpi]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-base flex flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-6 max-w-md mx-auto w-full">
      {/* In-page back to the Sales Coach home (audit F1/F2 completion, founder "covers all" pick 2026-08-23).
          Door Log renders no TopBar, so the systemic TopBar back button can't reach it; this is its equivalent.
          IDLE-ONLY — never shown mid-knock/record/name so it can't intrude on the field flow. `self-start` keeps
          it a small top-left affordance, not a full-width row. */}
      {state === "idle" && (
        <Link
          href="/dashboard/sales-coach"
          className="inline-flex items-center gap-1.5 -ml-1 mb-2 px-2 py-1.5 rounded-lg text-[13px] font-medium text-secondary hover:text-primary active:bg-surface-raised transition-colors self-start"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden /> Sales Coach
        </Link>
      )}
      {sendError && (
        <button
          type="button"
          onClick={() => setSendError(null)}
          className="mb-3 w-full rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2.5 text-left text-sm text-red-600 dark:text-red-300 active:scale-[0.99] transition-transform"
        >
          ⚠ {sendError} <span className="text-red-400/70">(tap to dismiss)</span>
        </button>
      )}
      {notice && (
        <button
          type="button"
          onClick={() => setNotice(null)}
          className="mb-3 w-full rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-left text-sm text-amber-700 dark:text-amber-300 active:scale-[0.99] transition-transform"
        >
          ⓘ {notice} <span className="text-amber-600/70 dark:text-amber-400/70">(tap to dismiss)</span>
        </button>
      )}
      {undoable && state === "idle" && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 flex w-full items-center justify-between gap-3 rounded-xl border border-default bg-surface-raised px-3 py-1.5 text-sm"
        >
          <span className="text-secondary">
            Logged: <b className="text-primary font-semibold">{undoable.label}</b>
          </span>
          <button
            type="button"
            onClick={() => void undoLast()}
            className="min-h-[36px] rounded-lg px-3 font-semibold text-brand hover:bg-surface active:scale-[0.98] transition-transform"
          >
            Undo
          </button>
        </div>
      )}
      {state === "idle" && (
        <div className="grid grid-cols-4 gap-2 mb-2">
          {/* Not loaded (or the load failed): a dash, never a confident 0 (review 2026-12-14). */}
          {[
            { label: "Knocked", val: kpi ? kpi.doorsKnocked ?? 0 : "—", accent: false },
            { label: "Sold", val: kpi ? kpi.sold ?? 0 : "—", accent: true },
            { label: "Go-Backs", val: kpi ? kpi.goBacks ?? 0 : "—", accent: false },
            { label: "Not Int.", val: kpi ? kpi.notInterested ?? 0 : "—", accent: false },
          ].map((t) => (
            <div
              key={t.label}
              className={`rounded-2xl border p-2.5 text-center ${
                t.accent ? "border-ember-400/40 bg-ember-400/[0.08]" : "border-default bg-surface"
              }`}
            >
              <div className={`text-2xl font-bold tabular-nums ${t.accent ? "text-brand" : "text-primary"}`}>
                {t.val}
              </div>
              <div className="text-[10px] uppercase tracking-wide text-muted mt-0.5">{t.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* "View last pitch result" (founder 2026-08-24) — appears in IDLE after the rep ends a session (saves a
          recorded pitch), opening that pitch's after-pitch result in one tap instead of navigating to the Pitch
          Performance page and finding it. OPTIONAL + non-blocking: a secondary affordance above the field flow,
          never competing with the primary Record Pitch / No Answer thumb actions. Kept out of the bottom thumb
          zone so it can't be mis-tapped mid-flow. */}
      {state === "idle" && justSavedPitch && (
        <Link
          href="/dashboard/sales-coach/doors/report-card/latest"
          className="mb-2 w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-ember-400/40 bg-ember-400/[0.06] px-4 py-3 text-sm font-semibold text-brand active:scale-[0.99] transition-transform"
        >
          <Sparkles className="w-4 h-4" aria-hidden />
          View last pitch result
          <ChevronRight className="w-4 h-4" aria-hidden />
        </Link>
      )}

      {/* Field states keep the thumb-zone bottom anchor (justify-end). The NAMING state top-aligns instead:
          it has a text input, and the fixed shell doesn't resize for the mobile keyboard, so a bottom-anchored
          form is fully hidden behind the keyboard (rep can't reach Save). Top-aligned, it sits above the keyboard. */}
      <div className={`flex-1 flex flex-col gap-4 pb-4 ${state === "naming" ? "justify-start pt-2" : "justify-end"}`}>
        {state === "idle" && (
          <>
            {/* Subtle anchor fills the empty middle so the screen feels intentional, not blank — kept minimal
                so the two thumb-zone actions below stay the focus (founder: nicer, without losing simplicity). */}
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center select-none">
              <div className="w-16 h-16 rounded-full border border-default bg-surface flex items-center justify-center">
                <DoorOpen className="w-7 h-7 text-brand/70" aria-hidden />
              </div>
              <p className="text-sm text-muted">Ready for the next door</p>
              {/* The way to pitch history now that Pitch Performance is not a tab (founder, 2026-10-01: match
                  the app, whose Door Log carries the same link). Quiet and in the middle, away from the thumb-zone
                  actions below, so it can't be mis-tapped mid-flow. */}
              <Link
                href="/dashboard/sales-coach/doors/report-card"
                className="text-sm font-semibold text-brand underline-offset-4 hover:underline"
              >
                See how your pitches went
              </Link>
            </div>
            {micDenied && (
              <p className="text-xs text-amber-400 text-center">
                Mic access is off — you can still log every outcome. Turn on mic access to also record
                pitches for coaching.
              </p>
            )}
            <button
              onClick={noAnswer}
              className="w-full min-h-[68px] rounded-2xl bg-surface border border-default text-primary text-lg font-semibold active:scale-[0.98] transition-transform"
            >
              <DoorClosed className="inline w-5 h-5 mr-2 -mt-1" aria-hidden />
              No Answer
            </button>
            {/* Mic available → record + analyze the pitch. Mic unavailable → log the outcome without a
                recording (founder 2026-08-21) so a mic-less rep is never locked out of logging a sale. */}
            {micDenied ? (
              <button
                onClick={logPitchNoRecord}
                className="w-full min-h-[96px] rounded-2xl bg-ember-400 text-[#09090B] text-xl font-bold active:scale-[0.98] transition-transform shadow-glow"
              >
                <ClipboardList className="inline w-6 h-6 mr-2 -mt-1" aria-hidden />
                Log Pitch
              </button>
            ) : (
              <button
                onClick={recordPitch}
                className="w-full min-h-[96px] rounded-2xl bg-ember-400 text-[#09090B] text-xl font-bold active:scale-[0.98] transition-transform shadow-glow"
              >
                <Mic className="inline w-6 h-6 mr-2 -mt-1" aria-hidden />
                Record Pitch
              </button>
            )}
          </>
        )}

        {state === "recording" && (
          // Discreet by request (reps record at the door): a small pulsing dot + timer and a subtle "Stop"
          // pill, not a loud full-width red button that broadcasts "recording" to the prospect.
          <div className="flex-1 flex flex-col items-center justify-center gap-7">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500/80 animate-pulse" aria-hidden />
              <span className="text-2xl font-semibold text-primary tabular-nums">
                {Math.floor(recorder.elapsedMs / 60000)}:
                {String(Math.floor((recorder.elapsedMs % 60000) / 1000)).padStart(2, "0")}
              </span>
            </div>
            <div className="flex items-end gap-1 h-10" aria-hidden>
              {Array.from({ length: 9 }).map((_, i) => {
                const mid = Math.abs(i - 4);
                const h = 6 + recorder.level * 34 * (1 - mid / 6);
                return (
                  <div
                    key={i}
                    className="w-1.5 rounded-full bg-ember-400/70 transition-[height] duration-75"
                    style={{ height: `${Math.max(5, h)}px` }}
                  />
                );
              })}
            </div>
            {/* LIVE capture-loss warning (founder 2026-08-23): the mic track died mid-pitch (screen-lock / DND /
                a phone call / another app took the mic) — the top "recorded no audio" cause. Tell the rep NOW so
                they can recover the pitch (unlock the phone / bring the app forward), instead of discovering it
                afterward. Prominent + honest — this is the moment the recording is being lost. */}
            {recorder.captureInterrupted && (
              <p className="max-w-xs text-center text-sm font-semibold text-red-600 dark:text-red-400" role="alert">
                ⚠ The mic stopped — audio isn&apos;t recording. Keep the screen on and the app open, then Stop and
                re-record this pitch.
              </p>
            )}
            <button
              onClick={stopRecord}
              aria-label="Stop recording"
              className="mt-1 inline-flex items-center gap-2 rounded-full bg-surface border border-default px-6 py-2.5 text-sm font-medium text-secondary active:scale-[0.97] transition-transform"
            >
              <Square className="w-3.5 h-3.5" aria-hidden /> Stop
            </button>
          </div>
        )}

        {state === "outcome" && (
          <div className="flex flex-col gap-3">
            <p className="text-center text-sm text-secondary mb-1">How did it go?</p>
            {OUTCOME_ORDER.map((o) => (
              <button
                key={o}
                onClick={() => pickOutcome(o)}
                className="w-full min-h-[64px] rounded-2xl bg-surface border border-default text-primary text-lg font-semibold active:scale-[0.98] transition-transform"
              >
                {OUTCOME_LABELS[o]}
              </button>
            ))}
            {/* Nobody came to the door — log No-Answer + discard the recording (founder feedback 2026-08-22:
                a stopped recording must not force a false Sold/Go-Back/Not-Interested). Set apart visually as
                the "none of the above" action so it never competes with a real outcome tap. */}
            <button
              onClick={notHome}
              className="mt-1 w-full min-h-[56px] rounded-2xl bg-surface border border-default text-secondary text-base font-semibold active:scale-[0.98] transition-transform"
            >
              <DoorClosed className="inline w-5 h-5 mr-2 -mt-1" aria-hidden />
              Not Home / No Answer
            </button>
          </div>
        )}

        {state === "naming" && (
          <div className="flex flex-col gap-4">
            <label htmlFor="pitch-name" className="text-sm text-secondary">
              Name this pitch ({OUTCOME_LABELS[pickedOutcome]})
            </label>
            <input
              id="pitch-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-surface border border-default rounded-xl px-4 py-3 text-primary text-lg focus:outline-none focus:border-ember-400/50"
            />
            <button
              onClick={save}
              disabled={busy}
              className="w-full min-h-[72px] rounded-2xl bg-ember-400 text-[#09090B] text-lg font-bold active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              <Check className="inline w-5 h-5 mr-2 -mt-1" aria-hidden />
              {busy ? "Saving…" : "Save & Next Door"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
