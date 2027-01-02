"use client";

import { useEffect, useRef, useState } from "react";
import { Upload, Loader2, UserCheck } from "lucide-react";
import { LoadingButton } from "@/components/sales-coach/ui/LoadingButton";
import { LearningHint } from "@/components/learning/LearningHint";
import { createClient } from "@/lib/supabase/client";
import { ConsentCheck, confirmRecordingConsent } from "@/components/remote-sales/RecordingConsent";
import { RECORDING_ACCEPT } from "@/lib/coach/remote/bulkImport";
import { errorText } from "@/lib/http/errorText";
import { answerMayHaveLanded } from "@/lib/http/fetchJson";

const TRANSCRIBE_NO_ANSWER =
  "The recording is saved, but transcribing it got no answer, so the transcript may still arrive. Check for it before transcribing again: each transcription is charged.";
// Re-transcribing writes no transcript lines: its result is only kept for a repeat press once it finishes, so "the
// transcript may still arrive" was false for it (cross-exam round 35).
const RETRANSCRIBE_NO_ANSWER = "Re-transcribing got no answer, so it may still be running.";
/** How long an upload's transcription may run on the server (upload-recording's 300 s limit, plus a little). It writes
 *  the transcript lines at the end, so a check inside this time that finds none does not mean none are coming. */
const TRANSCRIBE_WINDOW_MS = 310_000;


/**
 * SessionRecordingUpload — Live Sales Coach S1a.
 *
 * Upload a call recording → batch diarization → the agent ONE-TAPS which
 * speaker is them → the labeled transcript is appended to the session.
 *
 * Two-step because transcript segments are append-only (§3.1) and can't
 * hold raw speaker_0/1 labels: the upload returns the diarized segments,
 * this component holds them through the tap, then /label-transcript
 * appends them as agent/customer.
 */

type DiarizedSegment = { speakerId: string; text: string; seq: number };
type SpeakerSample = { speakerId: string; sample: string };

export function SessionRecordingUpload({
  sessionId,
  onLabeled,
  initialBlob = null,
  hasSavedRecording = false,
  autoRetranscribe = false,
  requireConsent = false,
  onTranscriptArrived,
  arrivedAction,
  onAutoRetranscribe,
  recordingRemoved = false,
}: {
  sessionId: string;
  /** The call's recording was deleted or erased (0610/0612): the server refuses another one for it, so the card says so
   *  and where a recording can go instead, rather than offering an upload that answers 410 (supervisor round 68). */
  recordingRemoved?: boolean;
  /** Reads the call again on the screen that shows its transcript, so lines that arrived after a lost answer are shown in
   *  place: "Reload the page" threw away whatever else was open or typed there (sweep 2026-12-25). */
  onTranscriptArrived?: () => Promise<unknown> | void;
  /** What onTranscriptArrived does, when it is more than showing: After Pitch builds the review from the lines (a paid
   *  run the person asks for by name), so its button says so instead of "Show the transcript" (review round 42). */
  arrivedAction?: string;
  /** Told when the auto re-transcribe fires, so the page can disarm it: a remount (the review build swaps this card for
   *  a spinner and back) must not start a second, charged transcription (review round 42). */
  onAutoRetranscribe?: () => void;
  /** Phone/video call (founder 2026-11-22): the rep confirms the prospect knew the call was recorded before uploading. */
  requireConsent?: boolean;
  onLabeled: () => void;
  /** F2: a recording handed in from the live coaching loop. When set,
   *  it's uploaded automatically (no file picker). */
  initialBlob?: Blob | null;
  /** Recovery: the session already has a saved recording (audio_asset_url) but
   *  no transcript — the orphaned state left by an STT outage. When true, offer
   *  "Re-transcribe from the saved recording" so the rep doesn't have to re-find
   *  and re-upload a file the server already holds. */
  hasSavedRecording?: boolean;
  /** Auto-recover (founder priority 2026-08-12 #2): when a live capture failed but the audio was persisted on
   *  Stop, kick off the re-transcribe AUTOMATICALLY on mount so the rep lands directly on the one-tap "which
   *  voice is you?" step instead of a manual "Re-transcribe" button. Fires once. Only the After-Pitch empty
   *  state passes it (with hasSavedRecording), so it never auto-fires on the live session page. */
  autoRetranscribe?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const labelingRef = useRef(false);
  // Synchronous latch for uploadBlob (audit F7): the `pending` button-disable lands a render late, so a
  // second entry (reselect a file, or the auto-upload racing a pick) would mint a SECOND signed upload +
  // finalize = double metered STT spend. Checked/set before the first await, released in finally.
  const uploadingRef = useRef(false);
  const [phase, setPhase] = useState<"idle" | "uploading" | "labeling" | "done">(
    "idle"
  );
  // Sub-stage of the "uploading" phase so the button tells the truth: a large phone recording spends real
  // time in the SENDING stage (bytes → storage) before transcription even starts. Showing "Transcribing…"
  // the whole time reads as frozen on a slow mobile upload (§3.4 honest state). "sending" → "transcribing".
  const [stage, setStage] = useState<"sending" | "transcribing">("sending");
  const [segments, setSegments] = useState<DiarizedSegment[]>([]);
  const [speakers, setSpeakers] = useState<SpeakerSample[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [erasedNow, setErasedNow] = useState(false);
  const [consentOk, setConsentOk] = useState(false);

  // Shared response handling for both transcription entry points (fresh upload
  // and re-transcribe-from-storage) — they return the identical {segments,speakers}
  // shape and feed the same speaker-tap step.
  // Transcribing with no answer: the audio is in storage, and each transcription is a new charge, so the sentence never
  // says to upload again (2026-12-25 sweep). Which call went unanswered decides what is true next (cross-exam round 35):
  //   "upload": upload-recording saves the words as transcript lines the moment they exist, so they may still arrive,
  //     and re-transcribing waits until a read shows no new lines (supervisor round 33: one press paid twice).
  //   "retranscribe": no lines are written; a finished result is usually kept (the route saves it best effort) and a
  //     repeat press then returns it with no new charge,
  //     while a press during the first run starts a second, charged one. So the button says "again anyway".
  const [lostOp, setLostOp] = useState<null | "upload" | "retranscribe">(null);
  const savedHere = lostOp !== null;
  // "unclear": lines are there, but the read before the upload failed, so whether they are new cannot be told.
  // "notYet": no new lines, but the transcription may still be running on the server, so re-transcribing still waits.
  const [transcriptCheck, setTranscriptCheck] = useState<null | "checking" | "none" | "notYet" | "arrived" | "unclear" | "failed">(null);
  // When the lost upload's transcription was sent (cross-exam round 37, D2).
  const lostSentAtRef = useRef(0);
  const retranscribeHeld = lostOp === "upload" && transcriptCheck !== "none" && transcriptCheck !== "unclear";
  const retranscribeAnyway = lostOp === "retranscribe" || (lostOp === "upload" && transcriptCheck === "unclear");
  // The transcript lines read just before an upload's transcription (their ids, joined), or null when that read failed.
  // A call that already had lines (a one-sided call in BlankReadRecovery) reads "arrived" only when they changed.
  const linesBeforeRef = useRef<string | null>(null);
  const [showing, setShowing] = useState(false);
  // A ref, so two presses before the screen redraws still read the call once (review round 43).
  const showingRef = useRef(false);
  const showArrived = async () => {
    if (!onTranscriptArrived || showingRef.current) return;
    showingRef.current = true;
    setShowing(true);
    try {
      await onTranscriptArrived();
    } finally {
      showingRef.current = false;
      setShowing(false);
    }
  };
  const readLineIds = async (): Promise<string | null> => {
    try {
      const r = await fetch(`/api/coach/sales-session/${sessionId}/segments`);
      const j = (await r.json().catch(() => null)) as { segments?: Array<{ id?: unknown }> } | null;
      if (!r.ok || !j || !Array.isArray(j.segments)) return null;
      return j.segments.map((x) => String(x?.id ?? "")).join(",");
    } catch {
      return null;
    }
  };
  // A check whose read fails again says so, so a screen reader hears that it did (sweep 2026-12-25).
  const [checkFailedAgain, setCheckFailedAgain] = useState(false);
  // Bumped whenever a transcription answers or is lost: a check still reading for an earlier press then says nothing,
  // or a late "arrived" would hide Re-transcribe on a card that already has its transcript (review round 43).
  const pressGen = useRef(0);
  const checkForTranscript = async () => {
    if (transcriptCheck === "checking") return;
    const wasFailed = transcriptCheck === "failed";
    const gen = pressGen.current;
    setTranscriptCheck("checking");
    const now = await readLineIds();
    if (gen !== pressGen.current) return;
    const before = linesBeforeRef.current;
    setCheckFailedAgain(now === null && wasFailed);
    if (now === null) setTranscriptCheck("failed");
    else if (now === "" || now === before) setTranscriptCheck(Date.now() - lostSentAtRef.current < TRANSCRIBE_WINDOW_MS ? "notYet" : "none");
    else setTranscriptCheck(before === null ? "unclear" : "arrived");
  };
  const transcribeAnswer = async (op: "upload" | "retranscribe", call: () => Promise<Response>): Promise<Response> => {
    const sentAt = Date.now();
    const lost = () => {
      lostSentAtRef.current = sentAt;
      pressGen.current += 1;
      setLostOp(op);
      setTranscriptCheck(null);
      return new Error(op === "upload" ? TRANSCRIBE_NO_ANSWER : RETRANSCRIBE_NO_ANSWER);
    };
    let res: Response;
    try {
      res = await call();
    } catch {
      throw lost();
    }
    const said = await res.clone().json().catch(() => null);
    if (answerMayHaveLanded(res.status, said)) throw lost();
    return res;
  };

  const applyTranscribeResponse = async (res: Response) => {
    const d = await res.json();
    if (!res.ok) throw new Error(d.error ?? `HTTP ${res.status}`);
    if (!d.segments?.length) {
      // Honest cause, not a misattribution (capture priority #3): a zero-segment result on a call the rep KNOWS
      // had speech is the transcription SERVICE failing to read good audio (the reported STT symptom) — NOT a
      // silent recording. Word it so it's true for both a genuinely-silent file AND a service miss, and never
      // reads as "your recording was empty" (which would make a rep abandon a good recording). Mirrors the
      // founder-approved After-Pitch "didn't connect / your audio was saved" framing.
      throw new Error(
        "The transcription came back empty. If this call had talking, that's usually a brief service issue — your audio is saved, so try again in a moment."
      );
    }
    setSegments(d.segments);
    setSpeakers(d.speakers ?? []);
    // The transcription answered: an earlier lost one no longer decides what the card says.
    pressGen.current += 1;
    setLostOp(null);
    setTranscriptCheck(null);
  };

  const uploadBlob = async (blob: Blob, name: string) => {
    if (uploadingRef.current) return; // F7 latch — before the first await, so a double-entry can't double-spend
    uploadingRef.current = true;
    setPhase("uploading");
    setStage("sending");
    setError(null);
    try {
      // 1. Mint a signed upload target — the server validates access (owner/manager),
      //    size, and type up front. The bytes never pass through this request.
      const signRes = await fetch(
        `/api/coach/sales-session/${sessionId}/upload-recording/sign`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: name,
            sizeBytes: blob.size,
            mimeType: blob.type || "audio/webm",
          }),
        }
      );
      if (!signRes.ok) {
        const d = await signRes.json().catch(() => null);
        throw new Error(
          d?.error ?? "Couldn't start the upload."
        );
      }
      const { bucket, storagePath, token } = await signRes.json();
      // 2. Upload the bytes DIRECT to Storage. This is the whole point: it bypasses the
      //    ~4.5 MB Vercel serverless request-body limit, so a real phone recording / voice
      //    memo (5-25 MB) uploads where the old through-function path silently failed.
      const supabase = createClient();
      const { error: upErr } = await supabase.storage
        .from(bucket)
        .uploadToSignedUrl(storagePath, token, blob);
      if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
      // Bytes are in storage — the slow part for a large mobile file is done. Now transcription.
      setStage("transcribing");
      linesBeforeRef.current = await readLineIds();
      // 3. Finalize: the server reads the real stored object, stamps the pointer, and
      //    transcribes from storage — returning the same { segments, speakers } shape.
      const res = await transcribeAnswer("upload", () =>
        fetch(`/api/coach/sales-session/${sessionId}/upload-recording`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ storagePath }),
        }),
      );
      await applyTranscribeResponse(res);
      setPhase("idle");
    } catch (err) {
      setError(errorText(err));
      setPhase("idle");
    } finally {
      uploadingRef.current = false;
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  // Recovery: re-transcribe the recording the server already holds (no re-upload).
  const retranscribingRef = useRef(false);
  const retranscribe = async () => {
    // Synchronous latch (same class as label() / uploadBlob, which are already ref-guarded): the phase-based
    // button disable lands a render too late to stop a fast double-click, and it doesn't stop the auto-fire
    // racing a manual click. A second /retranscribe is a whole extra batch diarization — a duplicate STT charge.
    if (retranscribingRef.current || retranscribeHeld) return;
    retranscribingRef.current = true;
    setPhase("uploading");
    setStage("transcribing"); // no upload here — the audio is already in storage.
    setError(null);
    try {
      const res = await transcribeAnswer("retranscribe", () => fetch(`/api/coach/sales-session/${sessionId}/retranscribe`, { method: "POST" }));
      await applyTranscribeResponse(res);
      setPhase("idle");
    } catch (err) {
      setError(errorText(err));
      setPhase("idle");
    } finally {
      retranscribingRef.current = false;
    }
  };

  // F2: auto-upload a live recording handed in from S1b (once).
  const uploadedBlobRef = useRef<Blob | null>(null);
  useEffect(() => {
    if (initialBlob && uploadedBlobRef.current !== initialBlob) {
      uploadedBlobRef.current = initialBlob;
      void uploadBlob(initialBlob, "live-recording.webm");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBlob]);

  // Auto-recover (#2): re-transcribe the saved recording on mount so a failed live capture self-heals to the
  // one-tap label step. Fires ONCE; only when explicitly enabled AND there's a saved recording to work from.
  const autoRetranscribedRef = useRef(false);
  useEffect(() => {
    if (autoRetranscribe && hasSavedRecording && !autoRetranscribedRef.current) {
      autoRetranscribedRef.current = true;
      onAutoRetranscribe?.();
      void retranscribe();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRetranscribe, hasSavedRecording]);

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (requireConsent) {
      try {
        await confirmRecordingConsent(sessionId, "upload");
      } catch (err) {
        setError(errorText(err, "Couldn't record that the prospect agreed."));
        e.target.value = "";
        return;
      }
    }
    await uploadBlob(file, file.name || "recording.webm");
  };

  const label = async (agentSpeakerId: string) => {
    // Synchronous latch: label-transcript APPENDS every segment
    // (appendTranscriptSegment, plain insert — no unique seq, and the table
    // is append-only/no-delete), so a double-click on a speaker button would
    // duplicate the entire transcript PERMANENTLY, poisoning the record the
    // after-pitch review + coaching scores run on. The phase-based button
    // disable is applied a render too late to stop the second click.
    if (labelingRef.current) return;
    labelingRef.current = true;
    setPhase("labeling");
    setError(null);
    try {
      const res = await fetch(
        `/api/coach/sales-session/${sessionId}/label-transcript`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ agentSpeakerId, segments }),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        // Erased at a customer's request while the picker was open (supervisor round 71): the recording is gone and the
        // transcript can never be saved, so the picker closes with the reason instead of offering a retry.
        if (res.status === 410 && d?.erased) {
          setSegments([]);
          setSpeakers([]);
          setErasedNow(true);
          setPhase("idle");
          return;
        }
        throw new Error(d?.error ?? `HTTP ${res.status}`);
      }
      setPhase("done");
      setSegments([]);
      setSpeakers([]);
      onLabeled();
    } catch (err) {
      setError(errorText(err));
      // Reset the latch so the rep can retry after a transient failure.
      labelingRef.current = false;
      setPhase("idle");
    }
  };

  if (erasedNow) {
    return (
      <p role="status" className="rounded-xl border border-default bg-surface p-3 text-xs text-secondary">
        This call was erased at a customer&apos;s request, so its recording and transcript can&apos;t be saved.
      </p>
    );
  }

  // Speaker-selection step (after a successful upload).
  if (recordingRemoved) {
    return (
      <p role="status" className="rounded-xl border border-default bg-surface p-3 text-xs text-secondary">
        This call&apos;s recording was deleted, so it can&apos;t take another one. To review a recording of this call, start a
        new call and upload it there.
      </p>
    );
  }

  if (speakers.length > 0) {
    return (
      <section className="rounded-xl border border-ember-400/30 bg-ember-400/[0.04] p-4">
        <p className="text-sm font-semibold text-primary mb-1">
          Which voice is you?
        </p>
        <p className="text-[11px] text-muted mb-3">
          Tap your own line so the transcript knows who&apos;s the agent and
          who&apos;s the prospect.
        </p>
        <LearningHint
          as="block"
          category="Sales Coach · Recording"
          title="Which voice is you?"
          whatItIs="After transcription, you tap the sample line that's your own voice so the transcript knows which side is you and which is the prospect."
          why="The machine can tell two voices apart, but not which is which. One tap from you fixes the labels — and every piece of coaching downstream depends on them being right."
          how="Read the short sample under each voice and tap 'That's me' on yours. It only takes one."
          principle="The one thing the machine can't know, you supply in a single tap."
        >
        <div className="space-y-2">
          {speakers.map((sp) => (
            <button
              key={sp.speakerId}
              type="button"
              disabled={phase === "labeling"}
              onClick={() => void label(sp.speakerId)}
              className="w-full text-left rounded-lg border border-default hover:border-strong bg-surface-raised p-3 transition-colors disabled:opacity-60"
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand">
                <UserCheck className="w-3.5 h-3.5" aria-hidden />
                That&apos;s me
              </span>
              <p className="text-xs text-secondary mt-1 italic">
                “{sp.sample}…”
              </p>
            </button>
          ))}
        </div>
        </LearningHint>
        {phase === "labeling" && (
          <p className="inline-flex items-center gap-1.5 text-xs text-muted mt-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
            Saving transcript…
          </p>
        )}
        {error && <p role="alert" className="text-xs text-red-300 mt-2">{error}</p>}
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-default bg-surface-raised p-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold text-primary">
            Upload a recording or voice memo
          </h2>
          <p className="text-[11px] text-muted mt-0.5">
            From your phone — iPhone Voice Memos or Android. We separate the two
            voices, then you tap which one is you.
          </p>
        </div>
        <LearningHint
          as="inline-block"
          category="Sales Coach · Recording"
          title="Upload recording"
          whatItIs="Uploads a saved call recording or phone voice memo (iPhone or Android) so the coach can transcribe it and separate the two voices."
          why="If you didn't run live coaching — or the live transcript didn't save — this is how the conversation still becomes something you can review and learn from. No recording, no review."
          how="Tap it, pick a voice memo or call recording from your phone, and wait while it transcribes. Then you'll tap which voice is you."
          principle="A call you don't capture is a lesson that evaporates."
        >
        {requireConsent && <ConsentCheck checked={consentOk} onChange={setConsentOk} past />}
        <LoadingButton
          pending={phase === "uploading"}
          disabled={requireConsent && !consentOk}
          onClick={() => fileRef.current?.click()}
          icon={<Upload className="w-3.5 h-3.5" aria-hidden />}
          pendingLabel={stage === "sending" ? "Uploading…" : "Transcribing…"}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#09090B] bg-ember-400 hover:bg-ember-500 disabled:opacity-60 px-3 py-2 rounded-lg transition-colors"
        >
          Upload recording
        </LoadingButton>
        </LearningHint>
        <input
          ref={fileRef}
          type="file"
          accept={RECORDING_ACCEPT}
          onChange={onPick}
          className="hidden"
        />
      </div>
      {(hasSavedRecording || savedHere) && (
        <div className="mt-3 pt-3 border-t border-default/60">
          {savedHere ? (
            // A read that failed is a failure, announced as one (sweep 2026-12-25).
            <p role={transcriptCheck === "failed" ? "alert" : "status"} className="text-[11px] text-muted mb-2">
              {lostOp === "retranscribe"
                ? "If it finished, re-transcribing again usually opens its result with no new charge. If it is still running, re-transcribing now starts a second one, charged again, so give it a few minutes first."
                : transcriptCheck === "arrived"
                  ? onTranscriptArrived ? "The transcript arrived." : "The transcript arrived. It shows on the call's page."
                  : transcriptCheck === "none"
                    ? "No new transcript yet. You can build it from the saved recording, with no need to find the file."
                    : transcriptCheck === "notYet"
                      ? "The transcript is not there yet. Transcribing can take up to five minutes, so check again in a little while before transcribing again: each transcription is charged."
                    : transcriptCheck === "unclear"
                      ? "This call has transcript lines, but whether they came from this upload could not be told. Look at them before transcribing again: each transcription is charged."
                      : transcriptCheck === "failed"
                        ? `The call could not be read just now, so the transcript may still be on its way. Check again in a moment.${checkFailedAgain ? " It still did not load." : ""}`
                        : "This call's recording is saved, and its transcript may still be on its way. Check for it before transcribing again."}
            </p>
          ) : (
            <p className="text-[11px] text-muted mb-2">
              This call&apos;s recording is saved, without a transcript yet. You can
              build it straight from the saved recording — no need to find the file.
            </p>
          )}
          {/* Reads the call again where its transcript is shown, in place (sweep 2026-12-25). */}
          {savedHere && onTranscriptArrived && (transcriptCheck === "arrived" || transcriptCheck === "unclear") && (
            <button
              type="button"
              disabled={showing}
              onClick={() => void showArrived()}
              className="mb-2 mr-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary border border-strong hover:bg-surface-raised disabled:opacity-60 px-3 py-2 rounded-lg transition-colors"
            >
              {arrivedAction
                ? showing ? "Building…" : arrivedAction
                : showing ? "Opening…" : transcriptCheck === "arrived" ? "Show the transcript" : "Show the lines"}
            </button>
          )}
          {retranscribeHeld && transcriptCheck !== "arrived" && (
            <button
              type="button"
              disabled={transcriptCheck === "checking"}
              onClick={() => void checkForTranscript()}
              className="mb-2 mr-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary border border-strong hover:bg-surface-raised disabled:opacity-60 px-3 py-2 rounded-lg transition-colors"
            >
              {transcriptCheck === "checking" ? "Checking…" : "Check for the transcript"}
            </button>
          )}
          {transcriptCheck !== "arrived" && (
          <LoadingButton
            pending={phase === "uploading"}
            disabled={retranscribeHeld}
            onClick={() => void retranscribe()}
            icon={<Loader2 className="w-3.5 h-3.5" aria-hidden />}
            pendingLabel="Re-transcribing…"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary border border-strong hover:bg-surface-raised disabled:opacity-60 px-3 py-2 rounded-lg transition-colors"
          >
            {retranscribeAnyway ? "Re-transcribe again anyway" : "Re-transcribe from saved recording"}
          </LoadingButton>
          )}
        </div>
      )}
      {phase === "uploading" && (
        <p className="inline-flex items-center gap-1.5 text-[11px] text-muted mt-2">
          <Loader2 className="w-3 h-3 animate-spin" aria-hidden />
          {stage === "sending"
            ? "Uploading your recording — a longer call can take a moment on mobile. Keep this screen open."
            : "Separating the two voices…"}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-red-300 mt-2">{error}</p>}
    </section>
  );
}
