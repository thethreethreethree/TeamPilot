"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/http/errorText";
import type { CueMode, TranscriptSpeaker, SalesContext } from "@/lib/data/salesCoach";
import {
  isFillerSpike,
  turnWpm,
  updatePaceBaseline,
  isPaceSpike,
  type PaceBaseline,
} from "@/lib/coach/v5/liveStress";
import { selectUnflushedSegments } from "@/lib/coach/v5/segmentFlush";
import { reportCaptureDiag, buildCaptureDiag } from "@/lib/coach/captureDiag";
import {
  detectF0,
  PitchSeparator,
  shouldNudgeAnchor,
} from "@/lib/coach/v5/pitchSeparation";
import {
  guessSpeakerFromContent,
  composeProvisional,
  shouldReleaseLock,
} from "@/lib/coach/v5/speakerAttribution";
import { canAttemptReconnect } from "@/lib/coach/v5/reconnectPolicy";
import {
  shouldScheduleCueAtCommit,
  reconcileCueAfterClassify,
} from "@/lib/coach/v5/cueCoordination";
import { decideCueDelivery } from "@/lib/coach/v5/cueDelivery";
import {
  formatCueMetric,
  summarizeCues,
  type CueTrace,
  type CueImportance,
} from "@/lib/coach/v5/cueInstrument";
import {
  computeConfidence,
  type ConfidenceRead,
} from "@/lib/coach/v5/liveConfidence";
import { cueFailureMessage } from "./cueFailureMessage";
import { micIsRepOnly } from "@/lib/coach/sessionContext";

import { measuredEndedAt } from "@/lib/coach/v5/liveTiming";
import {
  CallAudioTranscriber,
  floatTo16BitPCMBase64,
  prospectTurn,
  requestCallAudio,
  stopPartialTurns,
  type CallAudioState,
} from "@/lib/coach/v5/callAudio";
import { keytermsQuery } from "@/lib/coach/remote/vocabulary";

import { CALL_CAP_MESSAGE, msUntilCap } from "@/lib/coach/v5/callCap";
import { sendUntilStoredTellingRemoved } from "@/lib/coach/v5/chunkRetry";

/**
 * useLiveCoaching — Live Sales Coach S1b (the realtime loop).
 *
 * mic → Scribe v2 Realtime websocket (browser-direct, single-use token)
 * → rolling transcript → cue brain (on committed-transcript pauses +
 * on-demand) → flash TTS to the agent's earpiece.
 *
 * The live transcript is CUE FUEL only — held in the browser, NOT
 * persisted. Persisting it alongside S1a's post-call diarized transcript
 * would duplicate the conversation in the append-only table and corrupt
 * the review (§3.1). Only the cues are recorded (via /cue → appendCue).
 *
 * Protocol verified against ElevenLabs docs (2026-06-27): wss
 * /v1/speech-to-text/realtime?token=…, send {message_type:
 * "input_audio_chunk", audio_base_64, sample_rate, commit}, receive
 * partial_transcript / committed_transcript {.text}.
 *
 * UNTESTED end-to-end — needs a real key + a real call. Built to the
 * verified protocol; latency / websocket / audio / playback are yours to
 * confirm on hardware.
 */

export type LiveStatus = "idle" | "connecting" | "live" | "error";

const REALTIME_WS = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
// How many times to auto-reconnect the realtime socket after a mid-call drop before giving up (2026-08-21).
// A long call legitimately drops several times (the single-use STT token expires ~every 15 min, plus network
// blips), so the budget bounds CONSECUTIVE failed cycles (reset once a socket proves stable), not total drops.
const MAX_RECONNECTS = 6;
// A (re)connected socket must stay OPEN at least this long before its success refills the reconnect budget.
const RECONNECT_STABLE_MS = 8000;
// Stuck "I'm speaking" lock nudge: after this long of continuous hold, the panel warns the rep to
// release it. Long enough not to fire during a normal multi-sentence pitch, short enough to catch a
// left-on lock before it collapses many customer turns (founder 2026-08-21).
const LOCK_WARN_MS = 20_000;
// The MediaRecorder timeslice → a chunk (≈150-300 KB of webm audio) is emitted + uploaded this often, so the
// recording is durably in storage within ~15s of "now" no matter how the session ends (2026-08-21).
const AUDIO_CHUNK_MS = 15_000;

/**
 * Upload one live-recording audio chunk, fire-and-forget. Best-effort durability — a failure never affects
 * live capture or the transcript, and the clean-Stop full-blob persist still covers a Stopped call. NOT
 * keepalive: a chunk (~200 KB) exceeds the 64 KB keepalive body cap, so a chunk still in flight at a hard
 * tab-close may be lost (≤15s of tail) — every earlier chunk is already durably stored.
 */
/**
 * Close a WebSocket after DETACHING its handlers, so an INTENTIONAL close (teardown / reconnect) can never
 * fire onclose/onerror and re-enter the reconnect logic. Without this, the reconnect path is correct only
 * because the socket happens to be already-closed when teardownForReconnect runs — a fragile implicit property
 * (a future edit that reconnects from an OPEN socket would trigger a spurious second reconnect + inflate the
 * attempt counter → premature exhaustion). Enforcing it here at the chokepoint makes every intentional close
 * robustly inert. Standard WS-cleanup discipline.
 */
function detachAndCloseWs(ws: WebSocket | null): void {
  if (!ws) return;
  ws.onopen = null;
  ws.onmessage = null;
  ws.onerror = null;
  ws.onclose = null;
  try {
    ws.close();
  } catch {
    /* noop */
  }
}

/** Said once when the chunk route answers that this call's recording was deleted (410; 0610/0612, supervisor round 67). */
export const RECORDING_DELETED_LINE = "This call's recording was deleted, so the rest of it isn't being saved. Coaching carries on; start a new call to record again.";

function postAudioChunk(sessionId: string, seq: number, blob: Blob, recorderStartedAt?: number, onRemoved?: () => void): void {
  // Chunk 0 also carries WHEN the recorder started, on this browser's clock — the same clock every spokenAt uses — so
  // the server can place each line in the audio exactly (0300 audio_started_at; a trim then hides the right words).
  const recStart = seq === 0 && recorderStartedAt && Number.isFinite(recorderStartedAt) ? `&recStart=${Math.round(recorderStartedAt)}` : "";
  // Tried until it lands, with growing waits (supervisor round 65; chunkRetry.ts). seq 0 matters most — it carries the
  // webm header — and every chunk matters to a manager listening live, who can't hear past a missing one. The route
  // dedups on session+seq; the chunk is also in chunksRef for the clean-Stop full-blob persist.
  // A 410 (the call's recording was deleted) is never retried (chunkRetryWorth); the rep is told, once.
  void sendUntilStoredTellingRemoved(
    () =>
      fetch(`/api/coach/sales-session/${sessionId}/audio-chunk?seq=${seq}${recStart}`, {
        method: "POST",
        headers: { "Content-Type": blob.type || "audio/webm" },
        body: blob,
      }),
    () => onRemoved?.(),
  );
}
// Endpointing: Scribe's VAD commits a transcript at end-of-utterance, so a
// committed_transcript already means "they paused". This short SETTLE on
// top coalesces burst-commits within one turn (e.g. "I think…" then "…next
// month") before we cue — the tunable silence gate (Increment 3 tunes it).
// Replaces the old blanket 4s debounce that cued regardless of who spoke.
const TURN_SETTLE_MS = 700;
// Minimal anti-double-fire guard ONLY (founder 2026-06-30: 25s was "way
// too long" — the coach must cue on EVERY prospect turn-end with little
// delay). The conversation paces itself: cues fire only on prospect turns,
// and cueInFlight blocks overlap — so one cue per prospect turn is the
// natural rate. This short window only stops a stray late commit from
// re-firing the SAME turn's cue. On-demand ("coach me") bypasses it.
// Tunable.
const CUE_COOLDOWN_MS = 3000;
// F2 (audit 2026-07-01) — the stress cue gets its OWN, much longer cooldown:
// nudging a nervous rep about their nerves every few seconds would INCREASE
// stress (§3.3 over-cue) and hit the LLM on every spike (§5). Gated client-
// side BEFORE the call, so one steadying nudge per episode, cost bounded.
const STRESS_COOLDOWN_MS = 45000;
// Stall detection (tester feedback 2026-07-01): if the conversation goes
// quiet this long with no new speech, offer the brain a chance to nudge —
// but only if the last read phase wasn't a close (that silence is sacred).
const STALL_MS = 45_000;

// Volume/proximity attribution (founder 2026-06-30): the salesperson wears
// the mic, so their speech is LOUDER than the prospect across the room. NOT
// voice-ID — it's loudness/distance. Per-frame RMS below this is treated as
// silence/noise, not speech. Tunable defaults (Increment 3 tunes them).
const VOICE_NOISE_FLOOR = 0.004;
// A pitch cluster this confident (0..1) overrides the loudness guess for the
// provisional label; below it we defer to loudness (§3.4 — trust pitch only
// once the two clusters are actually separated).
const PITCH_TRUST = 0.5;
// Below this per-turn separation confidence the voice split is "struggling".
// If several recent in-person turns are this low AND the rep hasn't grounded
// the split with the manual anchor, we nudge them to tap "I'm speaking".
const PITCH_HINT_LOW_CONF = 0.5;
const PITCH_HINT_MIN_TURNS = 3; // don't nag before the clusters have a chance
// When only the salesperson's level is known yet, an utterance quieter than
// this fraction of it is taken to be the (farther) prospect.
const QUIET_RATIO = 0.65;

// A single attributed turn. Salesperson = "agent", prospect = "customer"
// (the existing TranscriptSpeaker terms). `pending` = the instant
// provisional label is showing; the content classifier hasn't returned yet.
type Turn = { text: string; speaker: TranscriptSpeaker; pending?: boolean; source?: string; spokenAt?: string; endedAt?: string };

/**
 * Proximity verdict from an utterance's mean loudness — the INSTANT,
 * content-independent provisional label (replaces the old alternation
 * guess). The salesperson is nearer the mic → louder. Adaptive: anchors
 * the first speaker as the salesperson (door-to-door, they open), learns
 * each side's level (EMA), and classifies later turns by nearest level.
 * Combined WITH (not replacing) the content classifier. Honest limit:
 * assumes the mic is AGENT-WORN; a table-placed mic breaks it.
 */
function volumeVerdict(
  energy: number,
  agentLevel: number | null,
  customerLevel: number | null,
  override: TranscriptSpeaker | null = null
): {
  speaker: TranscriptSpeaker;
  agentLevel: number | null;
  customerLevel: number | null;
} {
  if (energy <= 0) return { speaker: override ?? "agent", agentLevel, customerLevel };
  // (a) Ground truth — the rep toggled "I'm speaking". Trust the label AND
  // anchor that side's level HARD (0.5 weight vs 0.3 for a guess) so every
  // later unmarked turn's near/far decision is measured against the rep's REAL
  // level, not a first-speaker assumption (§1 — the correction trains the
  // auto path). NOTE (§4): a candidate improvement — unvalidated until the
  // accuracy log + a live call confirm it.
  if (override) {
    const ground = (prev: number | null) =>
      prev === null ? energy : prev * 0.5 + energy * 0.5;
    return {
      speaker: override,
      agentLevel: override === "agent" ? ground(agentLevel) : agentLevel,
      customerLevel:
        override === "customer" ? ground(customerLevel) : customerLevel,
    };
  }
  // Anchor: seed the loud/near level from the first utterance (provisional).
  if (agentLevel === null) {
    return { speaker: "agent", agentLevel: energy, customerLevel };
  }
  let aLevel = agentLevel;
  let cLevel = customerLevel;
  // (b) Louder = agent. In-person the rep holds the mic (near/loud); the
  // prospect is across the doorstep (far/quiet). If the "customer" cluster is
  // clearly louder than the "agent" one, the first-speaker seed was inverted
  // (e.g. the prospect opened the door) — swap so the agent is the louder
  // voice. The 1.15 margin stops it flapping when the two are close. NOTE
  // (§4): a fallible physical prior (a loud prospect breaks it) — candidate,
  // not proven; the content classifier + toggle carry the ambiguous cases.
  if (cLevel !== null && cLevel > aLevel * 1.15) {
    const t = aLevel;
    aLevel = cLevel;
    cLevel = t;
  }
  let speaker: TranscriptSpeaker;
  if (cLevel === null) {
    speaker = energy < aLevel * QUIET_RATIO ? "customer" : "agent";
  } else {
    speaker =
      Math.abs(energy - aLevel) <= Math.abs(energy - cLevel)
        ? "agent"
        : "customer";
  }
  const ema = (prev: number | null) =>
    prev === null ? energy : prev * 0.7 + energy * 0.3;
  return {
    speaker,
    agentLevel: speaker === "agent" ? ema(aLevel) : aLevel,
    customerLevel: speaker === "customer" ? ema(cLevel) : cLevel,
  };
}


/** A short earcon to the rep's output when they toggle "I'm speaking" (founder
 *  2026-07-03) — the rep holds the earbud as a mic, off-ear, so a tap gives no
 *  visual/tactile confirmation. ON = a quick rising tone; OFF = a falling one,
 *  so the STATE is distinguishable by ear. Kept short + moderate (the earbud is
 *  near the prospect — §3.4). Best-effort; silent if Web Audio is unavailable. */
function playToggleBeep(on: boolean) {
  try {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    void ctx.resume?.().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.connect(gain);
    gain.connect(ctx.destination);
    const t0 = ctx.currentTime;
    osc.frequency.setValueAtTime(on ? 620 : 880, t0);
    osc.frequency.linearRampToValueAtTime(on ? 940 : 500, t0 + 0.14);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
    osc.start(t0);
    osc.stop(t0 + 0.2);
    osc.onended = () => {
      try {
        void ctx.close();
      } catch {
        /* no-op */
      }
    };
  } catch {
    /* audio unavailable — no-op */
  }
}

/** Browsers refuse a fetch with keepalive whose body is over 64 KiB; keep a margin. */
export const KEEPALIVE_MAX_BYTES = 60_000;
/** Whether Stop's /finalize may use keepalive: only when its body fits — an over-size keepalive fetch is refused
 *  outright, even with the tab open (pre-Zoom review 2026-12-01). Bytes, not characters: UTF-8 text can be longer. */
export function finalizeKeepalive(body: string): boolean {
  return new TextEncoder().encode(body).length < KEEPALIVE_MAX_BYTES;
}

export function useLiveCoaching(sessionId: string, context?: SalesContext) {
  // Mode drives attribution: in-person = one mic holds both voices (attribute
  // agent vs prospect); video = mic is AGENT-ONLY (prospect is on the far end).
  // Held in a ref so the stable commit handler reads the current value.
  const contextRef = useRef(context);
  contextRef.current = context;
  const [status, setStatus] = useState<LiveStatus>("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [partial, setPartial] = useState("");
  // The prospect's side on a remote call (callAudio.ts, founder 2026-11-22): the shared call tab's audio, mixed into
  // the recording and transcribed on its own socket. "off" for in-person or when not requested.
  const [callAudio, setCallAudio] = useState<CallAudioState>("off");
  const [prospectPartial, setProspectPartial] = useState("");
  // The words in progress on each side, as last rendered — read by stop() (a stable callback) so they aren't lost.
  const partialRef = useRef(partial);
  partialRef.current = partial;
  const prospectPartialRef = useRef(prospectPartial);
  prospectPartialRef.current = prospectPartial;
  const callStreamRef = useRef<MediaStream | null>(null);
  const mixCtxRef = useRef<AudioContext | null>(null);
  const mixDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const callTranscriberRef = useRef<CallAudioTranscriber | null>(null);
  const callAudioLiveRef = useRef(false);
  // Speakerphone (review 2026-12-17): on a phone or video call whose audio comes out of a speaker next to this computer
  // — a cellphone on speaker, typically, which has no tab to share — the mic hears BOTH people. Then the mic is not
  // rep-only: the voices are told apart as in person (content, voice, the "I'm speaking" lock) instead of every line
  // being forced to the rep. Set per fresh Start; a reconnect keeps it.
  const micHearsBothRef = useRef(false);
  const [currentCue, setCurrentCue] = useState<string | null>(null);
  // After Pitch Summary cue loop (0080): the rep can confirm they USED the
  // current cue (source='rep_marked'), which the summary prefers over any
  // inference. cueMarked reflects that the current cue was confirmed.
  const [cueMarked, setCueMarked] = useState(false);
  const [mode, setMode] = useState<CueMode>("suggestion");
  const [error, setError] = useState<string | null>(null);
  // RECORDING_DELETED_LINE is said once per hook, not once per refused chunk (supervisor round 67).
  const recordingDeletedSaidRef = useRef(false);
  // Kept in its own state (supervisor round 68): through setError, the next error replaced it and it was never said again.
  const [recordingDeleted, setRecordingDeleted] = useState(false);
  // Visible cue lifecycle so failures show ON SCREEN, not just console
  // (the audio-cue debugging, 2026-06-27).
  const [cueStatus, setCueStatus] = useState<string>("");
  // A2/§3.6: the fluidity readout for the just-ended call (median/p90 latency +
  // delivered/held), shown in the UI on Stop so it's readable without DevTools.
  const [cueSummary, setCueSummary] = useState<string | null>(null);
  // Auto-coach toggle (founder request 2026-06-27): when ON, the coach
  // cues automatically at pauses — no pressing "coach me now". When OFF,
  // it stays quiet (transcript still runs).
  // Default OFF (founder revision 2026-07-28, Sales Coach revision PDF: "Coach
  // automatic guidance off by default") — GLOBAL, both modes. The rep opts INTO
  // automatic cueing rather than opting out. autoCoachRef below mirrors this.
  const [autoCoach, setAutoCoachState] = useState(false);
  // Manual speaker override (founder 2026-07-03): a TOGGLE the rep drives with
  // a single earbud tap. When ON, every committed utterance is locked to
  // "agent" — a hard override of the loudness/content guess — for clean script
  // separation on the rep's turns. OFF = the automatic attribution runs.
  const [agentSpeaking, setAgentSpeaking] = useState(false);
  // Stuck-lock warning (founder 2026-08-21): the lock is sticky, so a rep who forgets to tap it OFF
  // collapses the call to all-"agent". Smart auto-release (below) catches it when the customer gives an
  // obvious content tell; this timer is the belt-and-braces nudge for the case where no such tell fires —
  // after LOCK_WARN_MS of continuous hold the panel surfaces "still holding? tap to release". Cleared on
  // release (manual OR auto), on stop, and on teardown so it never fires stale.
  const [lockHeldWarning, setLockHeldWarning] = useState(false);
  const lockWarnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Pitch-anchor nudge (founder 2026-07-06): true when the in-person voice
  // separation is struggling and the rep hasn't anchored it yet — the panel
  // surfaces a hint to tap "I'm speaking". Ref mirrors state so the commit
  // handler can compare without a re-render churn; both reset on start/stop.
  const [anchorHint, setAnchorHint] = useState(false);
  const anchorHintRef = useRef(false);
  const recentPitchConfRef = useRef<number[]>([]);
  // F2: the recorded call audio, available after Stop, to feed the S1a
  // upload→diarize→label→review pipeline so a live session leaves a
  // persisted, reviewable record (§1.1). In-person only — the mic holds
  // both voices in a room; online video, it's agent-only.
  const [recordingBlob, setRecordingBlob] = useState<Blob | null>(null);
  // Whether the MediaRecorder is actively capturing call audio RIGHT NOW. This is the honest
  // signal the "not recording" banner needs: when the STT feed drops mid-call (status "error")
  // the recorder keeps running, so the audio is still being captured and is recoverable — the
  // banner must NOT tell the rep "nothing is being captured" in that case (§3.4, audit 2026-08-16).
  const [audioCapturing, setAudioCapturing] = useState(false);
  // #1 fix (2026-06-30): the live attributed turns (volume+content
  // speaker-separated) are persisted as the canonical transcript on Stop —
  // batch diarization can't separate a single far mic, so it collapsed
  // everything to "agent". True once the live transcript is saved.
  const [transcriptSaved, setTranscriptSaved] = useState(false);
  // True while the Stop's /finalize is in flight (pre-Zoom audit 2026-12-01). /finalize answers only after the coaching
  // engines and the pitch score — often a minute — and until then transcriptSaved is false, so the panel used to show
  // "Live transcription didn't capture this call" with a Recover button (a paid second transcription the label step
  // then refuses). The panel shows "saving" instead while this is true.
  const [finalizing, setFinalizing] = useState(false);
  // Live mic-level meter (0–1, smoothed) so the agent can SEE their volume —
  // it's the same RMS that drives proximity attribution, so a high bar when
  // they speak confirms they're the louder/near voice.
  const [micLevel, setMicLevel] = useState(0);
  // The coach's current read of the conversation phase (§3.6 — make its
  // understanding visible). Null until the brain has read a moment.
  const [phase, setPhase] = useState<string | null>(null);
  // Build 4 — the current signal-based confidence read (§3.6), or null.
  const [confidence, setConfidence] = useState<ConfidenceRead | null>(null);
  // Spec 4.3a — the 3-day silent-observe window. When the cue route reports it,
  // the coach is LISTENING, not broken; the panel says so (§3.6 make-it-visible),
  // so a first-days rep never reads the intentional silence as a bug.
  const [observing, setObserving] = useState(false);
  const [observeUntil, setObserveUntil] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  // Monotonic seq for the incremental chunk upload ("never lose the recording", 2026-08-21). Resets to 0 on a
  // fresh recording; PERSISTS across a reconnect (the recorder + its stream survive the drop), so the uploaded
  // chunks stay one contiguous, byte-concatenatable webm.
  const audioChunkSeqRef = useRef(0);
  // When MediaRecorder.start ran (browser clock, like spokenAt) — sent with chunk 0 as the audio clock's start (0300).
  const recorderStartedAtRef = useRef(0);
  // When this call's recorder first ran (kept across reconnects): the six-hour cap counts from here (callCap.ts, F5.7).
  const callLiveAtRef = useRef(0);
  // iOS Safari IGNORES MediaRecorder.start(timeslice) → no periodic chunks → the review-recording is lost on iOS
  // (same class as the Door Log fix 34a8ab71). Force a chunk via requestData() when the timeslice hasn't delivered.
  // Self-guarding (no-ops off a stopped/null recorder) + adaptive via lastAudioDataAt (INERT on Chrome/Android that
  // honor timeslice — so it cannot regress current non-iOS live coaching; it only activates on iOS).
  const chunkForceRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastAudioDataAtRef = useRef(0);
  // True once the MediaRecorder has been RECREATED mid-session (a mobile screen-lock ended the mic track → P0
  // rebuilt it). Then chunksRef spans two webm recordings, so the clean-Stop full blob would be corrupt at the
  // seam — onstop scans for the seam only in this case (the common single-recorder Stop is untouched).
  const recorderRecreatedRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  // Capture-blindness sweep (founder 2026-08-23): observe WHY the recorder yields no audio instead of swallowing
  // it. These feed the existing `audioCapturing` honest banner AND a `coach.capture_failed` diag on a
  // meaningful-duration session that captured nothing. Reset on a fresh start; persist across a reconnect.
  const captureSawDataRef = useRef(false);
  const captureRecorderErrorRef = useRef<string | null>(null);
  const captureTrackEndedRef = useRef(false);
  const captureTrackMutedRef = useRef(false);
  const captureStartedAtRef = useRef(0);
  const captureDiagSentRef = useRef(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  // Set true when the hook unmounts. start() awaits the mic prompt + token + ctx.resume BEFORE
  // its resources land in the refs above; if the component unmounts during one of those awaits,
  // the unmount cleanup frees nothing (refs still null) and start() would then build the mic
  // stream / recorder / AudioContext / socket on a dead component — leaving the mic indicator lit
  // forever. start() checks this after each await and tears down instead. Reset false on (re)mount
  // so a remount (incl. React strict-mode double-invoke) isn't wedged closed.
  const unmountedRef = useRef(false);
  const turnsRef = useRef<Turn[]>([]);
  // Session epoch — bumped on every start() and stop() (audit 2026-07-09 A6). An
  // in-flight /cue or /attribute captures the epoch at request time; if it resolves
  // after a stop→restart, the epoch no longer matches and the stale result is dropped
  // instead of writing a cue / speaker label into the NEW session. Additive-safe: it
  // can only DISCARD a superseded result, never suppress a valid one.
  const sessionEpochRef = useRef(0);
  const cueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Idempotency guard (bug fix, 2026-07-06): finalize appends the transcript, and
  // coaching_transcript_segments has NO unique(session_id, seq) constraint — so a
  // double Stop / double finalize would DUPLICATE the whole transcript and the
  // post-call dissect would read doubled turns (§3.1). Fire finalize once/session.
  const finalizedRef = useRef(false);
  // Incremental transcript persistence (2026-08-21 capture-loss fix). The live transcript used to live ONLY in
  // turnsRef and was written in one batch on Stop→/finalize — so any un-clean end (tab close, nav-away, WS drop,
  // rep never Stopping) lost the whole conversation (52% of sessions stored zero segments). Now a timer flushes
  // SETTLED turns to /segments every few seconds, and a pagehide beacon catches the rest, so a dropped session
  // keeps what was captured. flushedSegsRef tracks which seqs are already persisted (idempotent with finalize's
  // re-send — the table has unique(session_id, seq)).
  const flushedSegsRef = useRef<Set<number>>(new Set());
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Auto-reconnect on a mid-call WebSocket drop (2026-08-21 "session keeps dropping" fix). The ElevenLabs
  // realtime socket can close mid-session (network blip, single-use-token expiry on a long call, provider close);
  // before, the handler just went silently to "idle" and capture DIED with no recovery. Now a recoverable drop
  // re-runs start() (fresh token + socket + audio graph) while PRESERVING the transcript (reconnectingRef gates
  // the reset), bounded by MAX_RECONNECTS with backoff, and never after an intentional stop (stoppedRef).
  const reconnectAttemptsRef = useRef(0);
  const stoppedRef = useRef(false);
  const reconnectingRef = useRef(false);
  const startRef = useRef<() => void>(() => {});
  // Refill the reconnect budget only once a (re)connect has stayed OPEN this long — resetting it the instant
  // the socket opens let an open-then-instant-drop provider loop forever (2026-08-21 capture audit).
  const stableTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The turn index whose cue clock was started AT COMMIT by an obvious content
  // tell (before the LLM /attribute returned) — so classifyTurn doesn't reset
  // the timer and re-add the latency we just saved (L2 response time). -1 = none.
  const cueScheduledAtCommitRef = useRef(-1);
  const cueInFlightRef = useRef(false);
  const modeRef = useRef<CueMode>("suggestion");
  const lastCueAtRef = useRef(0); // F4 cooldown (ms epoch); 0 = never
  const currentCueIdRef = useRef<string | null>(null); // DB id of the shown cue
  // A2 instrumentation: every cue's latency+relevance trace, for the live-test
  // readout (median/p90 end-to-end + delivered/suppressed). Summary logged on stop.
  const cueTracesRef = useRef<CueTrace[]>([]);
  const lastStressCueAtRef = useRef(0); // F2 — stress-cue cooldown (ms epoch)
  const autoCoachRef = useRef(false); // mirrors autoCoach (default OFF, 2026-07-28) for ws closures
  const agentSpeakingRef = useRef(false); // mirrors agentSpeaking for ws closure
  // Separation-accuracy tally (§4/§3.6): auto-guess vs the toggle's ground
  // truth — turns "is separation better?" into a number we can watch.
  const sepAgreeRef = useRef(0);
  const sepTotalRef = useRef(0);
  const pitchAgreeRef = useRef(0);
  // Pitch-based acoustic separation (founder 2026-07-06) — a composing signal
  // alongside loudness + content (§A16). Fed per-frame F0; labels each committed
  // utterance by its pitch cluster with an honest confidence (§3.4).
  const pitchSepRef = useRef(new PitchSeparator());
  // Volume/proximity attribution: per-utterance energy accumulator + the
  // learned loudness level for each side (salesperson near/loud, prospect
  // far/quiet).
  const utterEnergyRef = useRef<{ sum: number; count: number }>({
    sum: 0,
    count: 0,
  });
  const agentLevelRef = useRef<number | null>(null);
  const customerLevelRef = useRef<number | null>(null);
  const micLevelRef = useRef(0); // smoothing accumulator for the meter
  // The coach's last read of the phase — shown to the agent (§3.6) and used
  // to keep the stall timer from breaking a sacred post-close silence.
  const lastPhaseRef = useRef<string | null>(null);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Build 3 — measurable stress. utteranceStart marks when the CURRENT
  // utterance began (first partial after a commit) → wall-clock speaking
  // duration for pace. paceBaseline is the rep's OWN rolling WPM norm.
  const utteranceStartRef = useRef<number | null>(null);
  const paceBaselineRef = useRef<PaceBaseline>({ mean: 0, count: 0 });
  // Build 4 — confidence read: a rolling window of the rep's recent stress
  // flags, aggregated (with talk-ratio) into a coarse, signal-based read.
  const recentStressRef = useRef<{ filler: boolean; pace: boolean }[]>([]);
  // Latest confidence read, for the cue brain (Option 3 — a hint, not a gate).
  const confidenceRef = useRef<ConfidenceRead | null>(null);

  // Speak a cue privately to the agent (reuses Jeff's flash TTS).
  const speakCue = useCallback(async (text: string) => {
    try {
      setCueStatus("Speaking…");
      // Agent-authed TTS — NOT /api/care/tts (that needs a customer
      // x-care-session token → 401 on the dashboard, the "no cue audio"
      // root cause, 2026-06-27).
      const res = await fetch("/api/coach/sales-session/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        const raw = await res.text().catch(() => "");
        let detail = raw.slice(0, 160);
        try {
          detail = (JSON.parse(raw)?.error as string) ?? detail;
        } catch {
          /* keep raw */
        }
        setCueStatus(`Couldn't voice the cue (TTS ${res.status}): ${detail}`);
        // eslint-disable-next-line no-console
        console.warn("[live-coaching] cue TTS request failed", res.status, detail);
        return;
      }
      // Play through the AudioContext (already unlocked by the Start click,
      // a user gesture) rather than a fresh new Audio() — browser autoplay
      // policy blocks programmatic Audio.play() that isn't tied to a
      // gesture, which is the most likely cause of "no cue audio"
      // (2026-06-27 diagnosis). Reuses the same ctx as mic capture.
      const ctx = ctxRef.current;
      if (!ctx) {
        // eslint-disable-next-line no-console
        console.warn("[live-coaching] no AudioContext to play the cue");
        return;
      }
      if (ctx.state === "suspended") await ctx.resume();
      const arrayBuf = await res.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf);
      const node = ctx.createBufferSource();
      node.buffer = audioBuf;
      node.connect(ctx.destination);
      node.onended = () => setCueStatus("");
      node.start();
      // F3 (audit 2026-06-27): starting playback ≠ audible. Don't assert
      // they heard it — point at the output device if they didn't.
      setCueStatus("🔊 Cue sent to your earpiece — check your output if you don't hear it.");
    } catch (err) {
      setCueStatus(
        `Couldn't play the cue audio: ${err instanceof Error ? err.message : String(err)}. The text is shown above.`
      );
      // eslint-disable-next-line no-console
      console.warn("[live-coaching] cue TTS failed", err);
    }
  }, []);

  // onDemand bypasses the cooldown + forces a response (the agent asked).
  // stall = the client's silence timer fired. stress = MEASURED filler/pace
  // spike on the rep's turn (build 3); still cooldown-gated + brain-decided.
  const invokeCue = useCallback(
    async (
      onDemand = false,
      stall = false,
      stress?: { fillerSpike: boolean; paceSpike: boolean },
      // Fix A (audit 2026-07-06): the delay the agent actually feels starts when
      // the prospect STOPPED talking (the turn commit) — NOT when this callback
      // runs, which for the auto-cue path is ~700ms later (after the settle). The
      // auto-cue caller passes the commit time; on-demand/stall default to now.
      triggeredAtArg?: number
    ) => {
      const triggeredAt = triggeredAtArg ?? performance.now();
      // A6: the session this cue belongs to. If it changes before we deliver (the
      // rep hit Stop/Start during the round-trip), we drop the cue instead of
      // speaking a stale-session cue into the new one.
      const cueEpoch = sessionEpochRef.current;
      // Fix B (audit 2026-07-06): record a trace on EVERY exit branch, not just
      // the success path — else the readout undercounts failures + cooldown
      // suppressions (A14 completeness / A2 honest measurement).
      const recordTrace = (t: Partial<CueTrace> & { delivered: boolean }) => {
        const trace: CueTrace = {
          triggeredAt,
          mode: contextRef.current ?? "in_person",
          ...t,
        };
        cueTracesRef.current.push(trace);
        // eslint-disable-next-line no-console
        console.info(formatCueMetric(trace));
      };
      if (cueInFlightRef.current) return;
      const live = turnsRef.current;
      if (live.length < 2) {
        // "Coach me now" shouldn't feel dead when there's nothing to read
        // yet (image 1: button did nothing).
        if (onDemand) {
          setCueStatus("Still listening — say a bit more, then ask again.");
        }
        return;
      }
      if (
        !onDemand &&
        lastCueAtRef.current > 0 &&
        Date.now() - lastCueAtRef.current < CUE_COOLDOWN_MS
      ) {
        recordTrace({ delivered: false, suppressReason: "cooldown" });
        return; // within cooldown — don't auto-cue over a fresh cue
      }
      cueInFlightRef.current = true;
      if (onDemand) setCueStatus("Thinking…");
      let llmStartedAt = triggeredAt;
      try {
        llmStartedAt = performance.now();
        const res = await fetch(`/api/coach/sales-session/${sessionId}/cue`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: modeRef.current,
            // §3.3 RESTRAINT (tester feedback 2026-07-01, reversing the
            // 2026-06-30 force-every-turn): AUTO cues go through the
            // understanding gate — the brain reads the phase and stays
            // silent unless phase + a high-value trigger align. Only
            // on-demand ("coach me now") forces a response.
            force: onDemand,
            // The client's stall timer fired (long silence). The brain still
            // decides — a post-close silence stays sacred.
            stall,
            // Measured stress on the rep's latest turn (build 3), or omitted.
            stress,
            // Option 3 — the rep's overall confidence read as a HINT (not a
            // gate): steady → lean silent; wavering/unsteady → lean supportive.
            confidence: confidenceRef.current?.hasEnough
              ? confidenceRef.current.level
              : undefined,
            // Attributed turns — the brain reads WHO said what.
            liveTranscript: live.slice(-12).map((t) => ({
              speaker: t.speaker,
              text: t.text,
            })),
          }),
        });
        if (!res.ok) {
          recordTrace({
            llmStartedAt,
            llmEndedAt: performance.now(),
            delivered: false,
            suppressReason: `http-${res.status}`,
          });
          if (onDemand) {
            const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
            setCueStatus(cueFailureMessage(res.status, body?.error));
          }
          return;
        }
        const llmEndedAt = performance.now();
        const data = await res.json();
        // 3-day observe (spec 4.3a): the route silenced a PROACTIVE cue because
        // this rep is still in their listening window. Surface it, don't hide it.
        if (data?.observing) {
          setObserving(true);
          if (typeof data.observeUntil === "string") setObserveUntil(data.observeUntil);
        }
        const c = data?.cue ?? {};
        // Capture the coach's read of the moment (§3.6 make it visible),
        // even when it stays silent, and remember the phase so the stall
        // timer never breaks a sacred post-close silence.
        if (typeof c.phase === "string") {
          lastPhaseRef.current = c.phase;
          setPhase(c.phase);
        }
        const importance: CueImportance =
          c.importance === "high" || c.importance === "low" ? c.importance : "medium";
        // Delivery gate (Piece 2 — the single best cue, §3.3): the engine already
        // applied the §3.2 understanding gate; this drops "low" cues so only what
        // matters reaches the ear. On-demand always delivers (the rep asked).
        const decision = decideCueDelivery({
          shouldCue: !!c.shouldCue,
          hasCue: typeof c.cue === "string" && c.cue.length > 0,
          importance,
          onDemand,
        });
        let deliveredAt: number | undefined;
        // A6: only deliver if we're still in the SAME session the cue was requested
        // for. If not, fall through (deliveredAt stays undefined → recorded as
        // not-delivered) rather than speaking a stale cue into the new session.
        if (decision.deliver && cueEpoch === sessionEpochRef.current) {
          lastCueAtRef.current = Date.now(); // start the cooldown
          // Track the persisted cue id so the rep can mark it "used" (0080).
          currentCueIdRef.current = (data?.cueId as string | null) ?? null;
          setCueMarked(false);
          setCurrentCue(c.cue);
          deliveredAt = performance.now(); // cue reaches the ear (TTS start)
          void speakCue(c.cue);
        } else if (onDemand) {
          // force was on, so this is rare — but don't leave the button dead.
          setCueStatus("Coach had nothing pressing to add right now.");
        }
        recordTrace({
          llmStartedAt,
          llmEndedAt,
          deliveredAt,
          importance,
          phase: typeof c.phase === "string" ? c.phase : undefined,
          trigger: typeof c.trigger === "string" ? c.trigger : undefined,
          delivered: decision.deliver,
          suppressReason: decision.suppressReason,
        });
      } catch (err) {
        recordTrace({
          llmStartedAt,
          delivered: false,
          suppressReason: "exception",
        });
        if (onDemand) setCueStatus(cueFailureMessage(null));
        // eslint-disable-next-line no-console
        console.warn("[live-coaching] cue request failed", err);
      } finally {
        cueInFlightRef.current = false;
      }
    },
    [sessionId, speakCue]
  );

  const requestCue = useCallback(() => {
    if (cueTimerRef.current) clearTimeout(cueTimerRef.current);
    void invokeCue(true); // on-demand bypasses the cooldown
  }, [invokeCue]);

  // Rep confirms they USED the current cue → records a rep_marked outcome
  // (0080). First-party truth the After Pitch Summary prefers over inference.
  // Best-effort: a failure just leaves the post-call inference to fill in.
  const markCueUsed = useCallback(async () => {
    const cueId = currentCueIdRef.current;
    if (!cueId) return;
    setCueMarked(true); // optimistic — the confirmation is the visible result
    try {
      await fetch(`/api/coach/sales-session/${sessionId}/cue-outcome`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cueId, determination: "followed" }),
      });
    } catch {
      /* best-effort; inference still closes the loop post-call */
    }
  }, [sessionId]);

  // Content-classify a just-committed turn (Increment 2). Replaces the
  // provisional label with the real, CONTENT-based one, then — and only
  // then — decides whether to jump in. The cue trigger is gated on the
  // CONTENT label, so a wrong provisional label never produces a wrong cue.
  const classifyTurn = useCallback(
    async (
      index: number,
      text: string,
      priorSpeaker: TranscriptSpeaker,
      volHint: TranscriptSpeaker
    ) => {
      // A6: the session this attribution belongs to. If /attribute resolves after a
      // stop→restart, turnsRef has been reset/refilled by the new session, and writing
      // `speaker` at `index` would mislabel a FRESH-session turn. Drop it instead.
      const turnEpoch = sessionEpochRef.current;
      const settleLabel = (speaker: TranscriptSpeaker | null) => {
        if (turnEpoch !== sessionEpochRef.current) return;
        turnsRef.current = turnsRef.current.map((t, i) =>
          i === index
            ? { ...t, speaker: speaker ?? t.speaker, pending: false }
            : t
        );
        setTurns(turnsRef.current);
      };
      try {
        const before = turnsRef.current.slice(Math.max(0, index - 6), index);
        const res = await fetch("/api/coach/sales-session/attribute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recentTurns: before.map((t) => ({ speaker: t.speaker, text: t.text })),
            latestText: text,
            priorSpeaker,
            // The proximity prior — loud=salesperson, quiet=prospect.
            volumeHint: volHint,
          }),
        });
        let speaker: TranscriptSpeaker | null = null;
        let dbg = res.ok ? "" : `http=${res.status}`;
        if (res.ok) {
          const j = await res.json();
          dbg = (j?.debug as string) ?? "";
          if (j?.speaker === "agent" || j?.speaker === "customer") {
            speaker = j.speaker;
          }
        }
        // Final label = content if the classifier produced one, else the
        // volume verdict (the provisional already on the turn). So a null
        // content result now falls back to LOUDNESS, not an alternation guess.
        settleLabel(speaker);
        const finalSpeaker = speaker ?? turnsRef.current[index]?.speaker;
        // eslint-disable-next-line no-console
        console.info(
          `[live-coaching] turn #${index + 1} vol=${volHint} content=${speaker ?? "(null→kept vol)"} → ${finalSpeaker} | ${dbg}`
        );
        // Jump in ONLY if the prospect spoke AND this is still the latest
        // turn (a newer commit supersedes — it'll run its own trigger).
        // Reconcile the cue clock against what the commit scheduler did (pure
        // logic in cueCoordination.ts, regression-pinned there):
        //  - "keep"     — the instant content-guess already started this turn's
        //                 clock (L2); leave it — resetting re-adds the latency.
        //  - "schedule" — the LLM is the FIRST to determine prospect; start it.
        //  - "cancel"   — the guess said prospect but the LLM disagrees.
        // HONEST LIMIT (§3.4): "cancel" is BEST-EFFORT. It only wins the race
        // when /attribute returns UNDER TURN_SETTLE_MS (700ms); an LLM call
        // usually takes longer, so the timer has already fired and clearTimeout
        // is a no-op on an expired timer — the early cue already went out on the
        // (rare) wrong content tell. That residual risk is the ACCEPTED
        // latency↔accuracy tradeoff of L2 (founder: "very little or no delay"):
        // it's gated on a HIGH-PRECISION content tell (exactly-one-side match),
        // it self-corrects (the label settles here; later cues are right), and
        // invokeCue's own §3.3 gate often stays silent anyway. Do NOT trust
        // "cancel" as a hard interlock — reducing the risk further means waiting
        // on the LLM, which re-adds the latency L2 removes.
        const cueAction = reconcileCueAfterClassify({
          scheduledAtCommit: cueScheduledAtCommitRef.current === index,
          finalSpeaker,
          isLatestTurn: index === turnsRef.current.length - 1,
          autoCoach: autoCoachRef.current,
        });
        if (cueAction === "schedule") {
          if (cueTimerRef.current) clearTimeout(cueTimerRef.current);
          // Fix A: stamp the turn-end so the measured latency includes the settle.
          const turnEndedAt = performance.now();
          cueTimerRef.current = setTimeout(
            () => void invokeCue(false, false, undefined, turnEndedAt),
            TURN_SETTLE_MS
          );
        } else if (cueAction === "cancel") {
          if (cueTimerRef.current) clearTimeout(cueTimerRef.current);
          cueScheduledAtCommitRef.current = -1;
        }
      } catch {
        settleLabel(null); // keep provisional, clear the pending flag
      }
    },
    [invokeCue]
  );

  // Flush settled (or, on end/unload, all remaining) captured turns to the append-only /segments route so the
  // transcript survives an un-clean end. Best-effort: a failure leaves the seqs unflushed for the next tick /
  // the Stop finalize. `useBeacon` sends via sendBeacon (survives page unload) — used on pagehide/nav-away.
  const flushSegments = useCallback(
    (includePending: boolean, useBeacon = false) => {
      const segs = selectUnflushedSegments(turnsRef.current, flushedSegsRef.current, includePending).slice(0, 500);
      if (segs.length === 0) return;
      const seqs = segs.map((s) => s.seq);
      const payload = { segments: segs.map((s) => ({ speaker: s.speaker, text: s.text, seq: s.seq, ...(s.source ? { source: s.source } : {}), ...(s.spokenAt ? { spokenAt: s.spokenAt } : {}), ...(s.endedAt ? { endedAt: s.endedAt } : {}) })) };
      const url = `/api/coach/sales-session/${sessionId}/segments`;
      const body = JSON.stringify(payload);
      if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        // sendBeacon carries same-origin cookies (auth) and survives unload. Fire-and-forget → mark optimistically.
        const ok = navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
        if (ok) seqs.forEach((s) => flushedSegsRef.current.add(s));
        return;
      }
      void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body })
        .then((r) => { if (r.ok) seqs.forEach((s) => flushedSegsRef.current.add(s)); })
        .catch(() => { /* best-effort — the same seqs retry next tick / on finalize */ });
    },
    [sessionId]
  );

  // Free the prospect's side (socket, share, mix) straight from refs — no setState, safe after unmount. The mix
  // context closes a beat later so the recorder's final chunk (flushed by stop()) isn't cut off.
  const freeCallAudio = useCallback(() => {
    callTranscriberRef.current?.stop();
    callTranscriberRef.current = null;
    callAudioLiveRef.current = false;
    // The shared tab's tracks stop WITH the mix, a beat after the recorder's final flush — stopping them first cut the
    // last moment of the prospect's audio from the recording (independent review 2026-11-22).
    const callStream = callStreamRef.current;
    callStreamRef.current = null;
    const mix = mixCtxRef.current;
    mixCtxRef.current = null;
    mixDestRef.current = null;
    setTimeout(() => {
      callStream?.getTracks().forEach((t) => t.stop());
      if (mix) void mix.close().catch(() => undefined);
    }, 1000);
  }, []);

  const stop = useCallback(() => {
    stoppedRef.current = true; // intentional stop → the ws.onclose below must NOT auto-reconnect
    if (flushTimerRef.current) { clearInterval(flushTimerRef.current); flushTimerRef.current = null; }
    // A6: invalidate any in-flight /cue or /attribute so a late resolution can't
    // write into a session that has ended (or the next one, after a restart).
    sessionEpochRef.current += 1;
    if (cueTimerRef.current) clearTimeout(cueTimerRef.current);
    if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
    if (stableTimerRef.current) { clearTimeout(stableTimerRef.current); stableTimerRef.current = null; }
    // #1 fix: persist the live attributed transcript (speaker-separated)
    // before teardown. This is the canonical transcript for in-person —
    // append-only, best-effort. A failure just leaves the recording-upload
    // fallback available.
    // Phone/video: the words still in progress at Stop become final lines (stopPartialTurns, pre-Zoom review).
    const tail = finalizedRef.current ? [] : stopPartialTurns({ repOnlyMic: micIsRepOnly(contextRef.current, micHearsBothRef.current), repPartial: partialRef.current, prospectPartial: prospectPartialRef.current });
    if (tail.length) {
      turnsRef.current = [...turnsRef.current, ...tail];
      setTurns(turnsRef.current);
    }
    const captured = turnsRef.current;
    if (captured.length > 0 && !finalizedRef.current) {
      // Guard: fire finalize at most ONCE per session (see finalizedRef) — a
      // second Stop would otherwise duplicate the transcript server-side.
      finalizedRef.current = true;
      // ONE server-side finalize (M3 structural fix, founder 2026-06-30).
      // The SERVER appends the transcript THEN generates + stores the Dissect
      // and Summary — so the admin reliably gets the dissect even if the
      // browser closes right after Stop. keepalive lets the request reach the
      // server during page unload; once received, the server runs to
      // completion independent of the client. Replaces the old client-side
      // segments→dissect→summary fire-and-forget (which dropped on tab-close).
      const finalizeBody = JSON.stringify({
        segments: captured.map((t, i) => ({
          speaker: t.speaker,
          text: t.text,
          seq: i,
          ...(t.source ? { source: t.source } : {}),
          ...(t.spokenAt ? { spokenAt: t.spokenAt } : {}),
          ...(t.endedAt ? { endedAt: t.endedAt } : {}),
        })),
      });
      setFinalizing(true);
      void fetch(`/api/coach/sales-session/${sessionId}/finalize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: finalizeBody,
        // Browsers refuse a keepalive request over 64 KB outright — even with the tab open — so a call past ~25-30
        // minutes never finalized (pre-Zoom audit 2026-12-01). keepalive only matters if the tab is closing; the
        // lines are already saved by the 4 s flush, and the backfill covers a closed tab. So: keepalive when it fits.
        keepalive: finalizeKeepalive(finalizeBody),
      })
        .then((r) => {
          if (r.ok) setTranscriptSaved(true);
        })
        .catch(() => {
          /* fallback: the recording-upload path stays available */
        })
        .finally(() => setFinalizing(false));
    }
    // Stop the recorder FIRST (its onstop builds the blob) while the
    // stream is still live.
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    } catch {
      /* noop */
    }
    recorderRef.current = null;
    if (chunkForceRef.current) { clearInterval(chunkForceRef.current); chunkForceRef.current = null; }
    try {
      procRef.current?.disconnect();
    } catch {
      /* noop */
    }
    procRef.current = null;
    try {
      void ctxRef.current?.close();
    } catch {
      /* noop */
    }
    ctxRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    detachAndCloseWs(wsRef.current); // intentional stop → detach so onclose can't re-enter reconnect
    wsRef.current = null;
    freeCallAudio();
    setProspectPartial("");
    setCallAudio((prev) => (prev === "off" ? prev : "off"));
    // A2 readout: the "is it fluid?" summary for this call — median/p90 end-to-end
    // cue latency + delivered/suppressed counts (§3.5 consequence, §3.6 visible).
    if (cueTracesRef.current.length > 0) {
      const s = summarizeCues(cueTracesRef.current);
      const line =
        `${s.delivered} cue${s.delivered === 1 ? "" : "s"} delivered, ` +
        `${s.suppressed} held back · ` +
        `median ${s.medianTotalMs ?? "—"}ms, p90 ${s.p90TotalMs ?? "—"}ms end-to-end · ` +
        // The stage breakdown is the part that decides the timing work: it names
        // WHERE the delay lives (settle/queue vs the LLM round-trip vs TTS), so
        // the total isn't just a number the founder can't act on (§4/A2).
        `where: settle ${s.medianQueueMs ?? "—"}ms · llm ${s.medianLlmMs ?? "—"}ms · tts ${s.medianTtsMs ?? "—"}ms`;
      // §3.6 make it visible — surface the fluidity readout in the UI too, not
      // just the console, so the readout is readable without DevTools.
      setCueSummary(line);
      // eslint-disable-next-line no-console
      console.info(
        `[cue-summary] delivered=${s.delivered} suppressed=${s.suppressed} ` +
          `median=${s.medianTotalMs ?? "—"}ms p90=${s.p90TotalMs ?? "—"}ms ` +
          `settle=${s.medianQueueMs ?? "—"}ms llm=${s.medianLlmMs ?? "—"}ms tts=${s.medianTtsMs ?? "—"}ms`
      );
    }
    setStatus("idle");
    setPartial("");
    micLevelRef.current = 0;
    setMicLevel(0);
    // "I'm speaking" is a live, moment-to-moment state — reset it on stop so it
    // never carries stale-ON into the next session and mislabels its first
    // turns (proactive audit, §1.5.2).
    agentSpeakingRef.current = false;
    setAgentSpeaking(false);
    if (lockWarnTimerRef.current) {
      clearTimeout(lockWarnTimerRef.current);
      lockWarnTimerRef.current = null;
    }
    setLockHeldWarning(false);
  }, [sessionId, freeCallAudio]);

  // Free every live-coaching media resource straight from the refs — NO setState, so it is safe
  // to call after the component has unmounted. Shared by the unmount cleanup AND start()'s
  // mid-await cancel path (stop() keeps its own inline teardown, which the audit verified sound).
  const teardownMedia = useCallback(() => {
    try {
      recorderRef.current?.stop();
    } catch {
      /* noop */
    }
    recorderRef.current = null;
    if (chunkForceRef.current) { clearInterval(chunkForceRef.current); chunkForceRef.current = null; }
    try {
      procRef.current?.disconnect();
    } catch {
      /* noop */
    }
    procRef.current = null;
    try {
      void ctxRef.current?.close();
    } catch {
      /* noop */
    }
    ctxRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    detachAndCloseWs(wsRef.current);
    wsRef.current = null;
    freeCallAudio();
    if (cueTimerRef.current) clearTimeout(cueTimerRef.current);
    if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
    if (flushTimerRef.current) { clearInterval(flushTimerRef.current); flushTimerRef.current = null; }
    if (lockWarnTimerRef.current) { clearTimeout(lockWarnTimerRef.current); lockWarnTimerRef.current = null; }
    if (stableTimerRef.current) { clearTimeout(stableTimerRef.current); stableTimerRef.current = null; }
  }, [freeCallAudio]);

  // Teardown for a RECONNECT (2026-08-21 capture fix): free ONLY the STT socket + audio graph (ws/proc/ctx),
  // and LEAVE the call recorder + mic stream RUNNING. The MediaRecorder records the raw mic and is independent
  // of the WS, so a dropped socket must NOT stop it — the old reconnect called teardownMedia() here, which
  // stopped the recorder + mic and discarded the captured audio on every drop (the regression behind ~93% of
  // calls saving no audio). Keeping the recorder alive means the recording is continuous AND remains the
  // upload→re-transcribe fallback even if STT never recovers. The 4s transcript flush timer is preserved too.
  const teardownForReconnect = useCallback(() => {
    try { procRef.current?.disconnect(); } catch { /* noop */ }
    procRef.current = null;
    try { void ctxRef.current?.close(); } catch { /* noop */ }
    ctxRef.current = null;
    detachAndCloseWs(wsRef.current); // detach handlers so this INTENTIONAL close can't re-enter reconnect
    wsRef.current = null;
    if (stableTimerRef.current) { clearTimeout(stableTimerRef.current); stableTimerRef.current = null; }
  }, []);

  const start = useCallback(async (opts?: { callAudio?: boolean; micHearsBoth?: boolean }) => {
    setError(null);
    // The call's own audio and a speakerphone are alternatives: with the tab shared, the mic stays the rep's side.
    if (!reconnectingRef.current) micHearsBothRef.current = !!opts?.micHearsBoth && !opts?.callAudio;
    if (!reconnectingRef.current) callLiveAtRef.current = 0; // a fresh call starts its six-hour clock again
    // Fresh readout per call — clear the prior session's traces + summary.
    cueTracesRef.current = [];
    setCueSummary(null);
    finalizedRef.current = false; // allow this session's finalize to fire once
    // A RECONNECT keeps the existing recorder + mic running (see below), so don't flip audioCapturing off —
    // that flicker is what read to the rep as "recording stopped" on every drop. Fresh start resets it.
    const isReconnect = reconnectingRef.current;
    if (!isReconnect) setAudioCapturing(false); // only becomes true once rec.start() succeeds below
    setStatus("connecting");
    // A6: new session epoch — any /cue or /attribute still in flight from a prior
    // session is now stale and will be dropped when it resolves.
    sessionEpochRef.current += 1;
    // Fresh start resets the transcript; an AUTO-RECONNECT (reconnectingRef) PRESERVES it so a mid-call drop
    // doesn't wipe what was captured — the same session continues appending from where it dropped.
    if (reconnectingRef.current) {
      reconnectingRef.current = false; // consume the reconnect flag
    } else {
      setTurns([]);
      turnsRef.current = [];
      flushedSegsRef.current = new Set();
      reconnectAttemptsRef.current = 0;
      stoppedRef.current = false;
    }
    setTranscriptSaved(false);
    // (Re)start incremental transcript persistence (2026-08-21 capture-loss fix): flush settled turns to the DB
    // every few seconds so a drop/close/never-Stop keeps the conversation.
    if (flushTimerRef.current) clearInterval(flushTimerRef.current);
    flushTimerRef.current = setInterval(() => flushSegments(false), 4000);
    utterEnergyRef.current = { sum: 0, count: 0 };
    pitchSepRef.current.reset();
    // Voice enrollment (9/2 meeting): the enrolled F0 is NOT seeded into the live pitch cluster yet — the
    // adversarial review found that a hard-anchored seed which differs from the rep's live pitch (calm
    // enrollment vs animated delivery, ≥25 Hz apart) INVERTS attribution, worse than the bootstrap. Founder
    // (2026-09-09) chose to un-wire it until a self-correcting seed is validated. PitchSeparator.seedAgentCentroid
    // remains as the tested primitive for that follow-up. The bootstrap runs unchanged in the meantime.
    pitchAgreeRef.current = 0;
    // Reset the separation-accuracy tally too (audit 2026-07-09): only pitchAgreeRef
    // was reset here, so sepTotal/sepAgree carried across a stop→start and the logged
    // "is separation better?" ratio was corrupted (stale denominator + out-of-sync
    // pitch count) after any restart.
    sepAgreeRef.current = 0;
    sepTotalRef.current = 0;
    agentLevelRef.current = null;
    customerLevelRef.current = null;
    micLevelRef.current = 0;
    setMicLevel(0);
    lastPhaseRef.current = null;
    setPhase(null);
    utteranceStartRef.current = null;
    paceBaselineRef.current = { mean: 0, count: 0 };
    lastStressCueAtRef.current = 0;
    recentStressRef.current = [];
    setConfidence(null);
    recentPitchConfRef.current = [];
    anchorHintRef.current = false;
    setAnchorHint(false);
    // Clear the cue-overlap guard: a prior session's /cue fetch may still be pending (no timeout on
    // it), and its flag is otherwise cleared only in its own finally. Without this reset a stop→start
    // over an in-flight cue leaves cueInFlightRef stuck true, so EVERY cue in the new session —
    // including on-demand "Coach me now" — silently returns at the guard until the stale fetch settles.
    cueInFlightRef.current = false;
    if (stallTimerRef.current) clearTimeout(stallTimerRef.current);

    // Schedule the next bounded reconnect (2026-08-21 capture fix): re-run start() with the transcript AND
    // the running recorder/mic preserved (teardownForReconnect frees only the socket + audio graph). Returns
    // false when out of budget / stopped / unmounted so the caller can fail LOUD instead of dying silently.
    // Used from BOTH a mid-session drop AND a failure DURING a reconnect attempt — so a transient token/network
    // hiccup on the retry no longer latches the session dead via stop() (the "drops and stays dropped" bug).
    const scheduleReconnect = (): boolean => {
      if (
        !canAttemptReconnect({
          stopped: stoppedRef.current,
          unmounted: unmountedRef.current,
          attempts: reconnectAttemptsRef.current,
          max: MAX_RECONNECTS,
        })
      ) {
        return false;
      }
      reconnectAttemptsRef.current += 1;
      setStatus("connecting");
      setTimeout(() => {
        if (stoppedRef.current || unmountedRef.current) return;
        reconnectingRef.current = true;
        teardownForReconnect();
        startRef.current();
      }, 500 * reconnectAttemptsRef.current);
      return true;
    };

    try {
      // 0. The prospect's side (remote calls, callAudio.ts). FIRST await on purpose: the browser only opens the
      //    share picker inside the Start click's user activation, and the mic prompt below can outlast it. A
      //    reconnect never re-asks — the share (and its own socket) outlive a mic-socket drop.
      if (!isReconnect) {
        freeCallAudio();
        setProspectPartial("");
        if (opts?.callAudio) {
          const got = await requestCallAudio();
          if (got.ok) {
            callStreamRef.current = got.stream;
            setCallAudio("connecting");
          } else {
            setCallAudio(got.state);
          }
        } else {
          setCallAudio("off");
        }
      }
      // 1. Mic. On a RECONNECT, REUSE the existing live stream — re-acquiring after a mobile
      //    background/screen-lock frequently fails or hangs and permanently ends capture. Only a fresh
      //    start (or a stream whose track has died) requests a new one.
      let stream: MediaStream;
      const existingStream = streamRef.current;
      const streamLive =
        !!existingStream && existingStream.getAudioTracks().some((t) => t.readyState === "live");
      if (isReconnect && existingStream && streamLive) {
        stream = existingStream;
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        // Capture-blindness sweep: a mic track that ENDS/MUTES mid-call (screen-lock / DND / a call / another app
        // taking the mic) silently stops audio. Flip the honest banner OFF the moment it dies (don't wait for the
        // next Stop) and note the cause for the diag.
        const micTrack = stream.getAudioTracks()[0];
        if (micTrack) {
          micTrack.onended = () => {
            captureTrackEndedRef.current = true;
            if (!unmountedRef.current) setAudioCapturing(false);
          };
          micTrack.onmute = () => {
            captureTrackMutedRef.current = true;
            if (!unmountedRef.current) setAudioCapturing(false);
          };
        }
      }
      // Unmounted while the mic prompt was open? Free the stream and abort before building anything.
      if (unmountedRef.current) {
        teardownMedia();
        return;
      }

      // F2: record the call audio in parallel for the post-call transcript/review (S1a pipeline).
      // Best-effort — a recorder failure must never block live coaching. On a RECONNECT, KEEP the
      // already-running recorder + its captured chunks (the recorder is WS-independent), so the recording
      // is continuous and nothing captured before the drop is discarded. Only a fresh start — or a
      // dead/absent recorder — (re)creates it, and only a fresh start clears the chunks.
      const recorderLive = !!recorderRef.current && recorderRef.current.state !== "inactive";
      if (!isReconnect || !recorderLive) {
        try {
          if (!isReconnect) {
            chunksRef.current = [];
            setRecordingBlob(null);
            audioChunkSeqRef.current = 0; // fresh recording → chunk seq restarts at 0
            recorderRecreatedRef.current = false; // fresh recording → no seam
            // Fresh capture-diagnostics accounting (founder 2026-08-23).
            captureSawDataRef.current = false;
            captureRecorderErrorRef.current = null;
            captureTrackEndedRef.current = false;
            captureTrackMutedRef.current = false;
            captureDiagSentRef.current = false;
            captureStartedAtRef.current = Date.now();
          } else {
            // Reconnect + we're (re)creating the recorder → the old one died mid-session (track loss). The
            // captured chunks now span two webm recordings; flag it so onstop drops the corrupt seam.
            recorderRecreatedRef.current = true;
          }
          // Both sides in ONE recording when the call's audio is shared: mic + call tab mixed into one track, so
          // the saved audio (and the after-call diarization) holds the prospect too. Built once per fresh start and
          // reused if the recorder is recreated on a reconnect; mic-only otherwise (unchanged behaviour).
          const callTrack = callStreamRef.current?.getAudioTracks()[0];
          if (!mixDestRef.current && callTrack && callTrack.readyState === "live") {
            try {
              const mix = new AudioContext();
              if (mix.state === "suspended") await mix.resume().catch(() => undefined);
              const dest = mix.createMediaStreamDestination();
              mix.createMediaStreamSource(stream).connect(dest);
              mix.createMediaStreamSource(new MediaStream([callTrack])).connect(dest);
              mixCtxRef.current = mix;
              mixDestRef.current = dest;
            } catch (err) {
              // eslint-disable-next-line no-console
              console.warn("[live-coaching] call-audio mix unavailable — recording the mic only", err);
            }
          }
          const recordStream = mixDestRef.current?.stream ?? stream;
          const rec = new MediaRecorder(recordStream);
          rec.onerror = (e: Event) => {
            const err = (e as unknown as { error?: { name?: string; message?: string } }).error;
            captureRecorderErrorRef.current = err?.name || err?.message || "MediaRecorder error";
            if (!unmountedRef.current) setAudioCapturing(false);
          };
          rec.ondataavailable = (e) => {
            lastAudioDataAtRef.current = Date.now(); // timeslice IS delivering → the force-interval stays a no-op
            if (e.data.size === 0) return;
            captureSawDataRef.current = true;
            chunksRef.current.push(e.data);
            // "Never lose the recording" (founder 2026-08-21): upload each chunk fire-and-forget so the audio
            // is in storage no matter how the session ends (drop / tab-close / never-Stop). Sequential
            // MediaRecorder chunks byte-concatenate into a valid webm — seq order is preserved server-side.
            void postAudioChunk(sessionId, audioChunkSeqRef.current++, e.data, recorderStartedAtRef.current, () => {
              if (recordingDeletedSaidRef.current) return;
              recordingDeletedSaidRef.current = true;
              setRecordingDeleted(true);
            });
          };
          rec.onstop = () => {
            // Capture has ended (stop/teardown) — the banner must no longer claim audio is recording.
            setAudioCapturing(false);
            const all = chunksRef.current;
            if (all.length === 0) {
              // A session that ran a MEANINGFUL length but captured NOTHING is a real capture failure — report the
              // ground-truth cause (capture-blindness sweep). A quick start/stop (<3s) with no chunks is not a
              // failure worth reporting. Once per session.
              const dur = captureStartedAtRef.current ? Date.now() - captureStartedAtRef.current : 0;
              if (dur > 3000 && !captureDiagSentRef.current) {
                captureDiagSentRef.current = true;
                reportCaptureDiag(
                  "live",
                  buildCaptureDiag({
                    sawData: captureSawDataRef.current,
                    chunkCount: 0,
                    chunksUploaded: audioChunkSeqRef.current,
                    durationMs: dur,
                    mimeType: rec.mimeType,
                    recorderError: captureRecorderErrorRef.current,
                    trackEnded: captureTrackEndedRef.current,
                    trackMuted: captureTrackMutedRef.current,
                    track: streamRef.current?.getAudioTracks()[0] ?? null,
                  }),
                  sessionId,
                );
              }
              return;
            }
            const buildBlob = (cs: Blob[]) => new Blob(cs, { type: cs[0]?.type || "audio/webm" });
            // Common case: one recorder for the whole call → the chunks are one valid webm.
            if (!recorderRecreatedRef.current) {
              setRecordingBlob(buildBlob(all));
              return;
            }
            // Seam case (recorder recreated mid-session): a later chunk begins a NEW webm header (0x1A45DFA3);
            // concatenating past it corrupts the blob. Keep only the first (valid) segment — mirrors the server
            // stitch's startsWithEbmlHeader. Async byte-read; fall back to the full blob on any error (never
            // lose the recording). Only runs in the recreate case, so the common Stop is untouched.
            void (async () => {
              try {
                let end = all.length;
                for (let i = 1; i < all.length; i++) {
                  const head = new Uint8Array(await all[i]!.slice(0, 4).arrayBuffer());
                  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
                    end = i;
                    break;
                  }
                }
                setRecordingBlob(buildBlob(all.slice(0, end)));
              } catch {
                setRecordingBlob(buildBlob(all));
              }
            })();
          };
          // Timeslice → ondataavailable fires every AUDIO_CHUNK_MS (not just once on stop), so chunks upload
          // DURING the call. onstop still yields the full blob from chunksRef, so the clean-Stop persist is
          // byte-identical behaviour.
          rec.start(AUDIO_CHUNK_MS);
          recorderStartedAtRef.current = Date.now();
          lastAudioDataAtRef.current = recorderStartedAtRef.current;
          // Force a chunk when the timeslice hasn't delivered (iOS). requestData() flushes only the delta (no dup);
          // its blob is a valid webm continuation chunk the upload path already handles. Cleared on teardown below.
          if (chunkForceRef.current) clearInterval(chunkForceRef.current);
          chunkForceRef.current = setInterval(() => {
            const r = recorderRef.current;
            if (!r || r.state !== "recording") return;
            if (Date.now() - lastAudioDataAtRef.current >= AUDIO_CHUNK_MS) {
              try { r.requestData(); } catch { /* unsupported → the clean-Stop blob remains the fallback */ }
            }
          }, AUDIO_CHUNK_MS);
          recorderRef.current = rec;
          // Audio is now being captured — true even if the STT feed later errors (the recorder
          // runs independently), which is exactly what keeps the "not recording" banner honest.
          setAudioCapturing(true);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn("[live-coaching] recorder unavailable", err);
        }
      }

      // 2. Single-use token (server-minted; key never reaches the browser).
      const tokRes = await fetch("/api/coach/sales-session/realtime-token", {
        method: "POST",
      });
      if (!tokRes.ok) {
        const b = (await tokRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(b?.error ?? "Couldn't get a realtime token.");
      }
      const { token, keyterms } = (await tokRes.json()) as { token: string; keyterms?: string[] };
      // Unmounted during the token round-trip? Free the stream + recorder and abort.
      if (unmountedRef.current) {
        teardownMedia();
        return;
      }

      // 3. AudioContext FIRST — prefer 16kHz so the PCM we send matches
      //    Scribe's default audio_format. We pass the real rate to the
      //    socket regardless.
      let ctx: AudioContext;
      try {
        ctx = new AudioContext({ sampleRate: 16000 });
      } catch {
        ctx = new AudioContext();
      }
      ctxRef.current = ctx;
      // Resume on the Start gesture so it can also play cue audio later
      // without hitting autoplay restrictions.
      if (ctx.state === "suspended") await ctx.resume();
      // Unmounted while the AudioContext was resuming? Free stream + recorder + ctx and abort
      // before opening the socket / building the audio graph.
      if (unmountedRef.current) {
        teardownMedia();
        return;
      }
      const sr = Math.round(ctx.sampleRate);

      // 4. WebSocket to Scribe v2 Realtime.
      //    commit_strategy=vad is REQUIRED: the default is "manual", which
      //    emits NOTHING unless the client sends commit:true — the cause of
      //    "socket open, audio sent, transcript empty" (2026-06-27 fix via
      //    the realtime AsyncAPI docs). audio_format matches our PCM rate.
      const ws = new WebSocket(
        `${REALTIME_WS}?token=${encodeURIComponent(token)}` +
          // language_code=eng forces English so Scribe doesn't mislabel accented/noisy English as another language
          // (founder 2026-08-26 — same fix as the batch STT; verified accepted by the batch API, extra query params
          // are ignored by the realtime socket if unsupported, so it can't break the connection).
          // include_timestamps=true (RSS Phase 2 follow-up): after each commit the service also sends
          // committed_transcript_with_timestamps, whose word span gives the line's real end time (liveTiming.ts).
          // It is handled in its OWN branch below and never creates a turn. (Incompatible only with
          // filter_background_audio, which this socket does not set.)
          `&model_id=scribe_v2_realtime&language_code=eng&commit_strategy=vad&include_timestamps=true&audio_format=pcm_${sr}` +
          // The company's vocabulary (0306, opt-in): repeated keyterms= — verified live 2026-11-22, echoed in session_started.
          keytermsQuery(keyterms ?? [])
      );
      wsRef.current = ws;

      // 4b. The prospect's socket — fresh start only, independent of this one (its own token, context, reconnect).
      const sharedTrack = callStreamRef.current?.getAudioTracks()[0];
      if (!isReconnect && sharedTrack && !callTranscriberRef.current) {
        const t = new CallAudioTranscriber({
          track: sharedTrack,
          wsUrl: (tok, rate) =>
            `${REALTIME_WS}?token=${encodeURIComponent(tok)}` +
            `&model_id=scribe_v2_realtime&language_code=eng&commit_strategy=vad&include_timestamps=true&audio_format=pcm_${rate}` +
            keytermsQuery(keyterms ?? []),
          getToken: async () => {
            const r = await fetch("/api/coach/sales-session/realtime-token", { method: "POST" });
            if (!r.ok) throw new Error(String(r.status));
            return ((await r.json()) as { token: string }).token;
          },
          onState: (st) => {
            callAudioLiveRef.current = st === "live";
            if (!unmountedRef.current) setCallAudio(st);
          },
          onPartial: (text) => {
            if (!unmountedRef.current) setProspectPartial(text);
          },
          onCommit: (text, startedAtMs) => {
            if (stoppedRef.current || unmountedRef.current) return;
            const index = turnsRef.current.length;
            turnsRef.current = [...turnsRef.current, prospectTurn(text, startedAtMs)];
            setTurns(turnsRef.current);
            // The prospect just finished a line — the same moment the in-person path waits for before cueing.
            // Known by source, so the cue clock starts now (no /attribute round-trip). A rep commit cancels it.
            if (cueTimerRef.current) clearTimeout(cueTimerRef.current);
            if (autoCoachRef.current) {
              cueScheduledAtCommitRef.current = index;
              const turnEndedAt = performance.now();
              cueTimerRef.current = setTimeout(
                () => void invokeCue(false, false, undefined, turnEndedAt),
                TURN_SETTLE_MS
              );
            }
          },
          onTimestamps: (text, words) => {
            const turns = turnsRef.current;
            for (let i = turns.length - 1; i >= Math.max(0, turns.length - 4); i--) {
              const tn = turns[i];
              if (tn && tn.source === "call-audio" && !tn.endedAt && tn.text === text) {
                const endedAt = measuredEndedAt(tn.spokenAt, words);
                if (endedAt) {
                  turnsRef.current = [...turns.slice(0, i), { ...tn, endedAt }, ...turns.slice(i + 1)];
                  setTurns(turnsRef.current);
                }
                break;
              }
            }
          },
        });
        callTranscriberRef.current = t;
        void t.start();
      }

      // 5. Audio graph. ScriptProcessorNode is deprecated but works;
      //    AudioWorklet is the eventual upgrade.
      const source = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      procRef.current = proc;
      source.connect(proc);
      // F2 (audit 2026-06-27): keep the ScriptProcessor alive via a MUTED
      // gain node instead of wiring the mic straight to the speakers —
      // proc->destination echoed the agent's own voice (and fed the cue
      // back into the mic on speakers). gain 0 = no output, but the node
      // still processes + sends audio over the websocket.
      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;
      proc.connect(muteGain);
      muteGain.connect(ctx.destination);

      let sentChunks = 0;
      proc.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const input = e.inputBuffer.getChannelData(0);
        // Per-frame RMS for proximity attribution. Only frames above the
        // noise floor count, so silence between words doesn't dilute the
        // utterance's loudness.
        let sumSq = 0;
        for (let i = 0; i < input.length; i += 1) {
          const s = input[i] ?? 0;
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / Math.max(1, input.length));
        if (rms > VOICE_NOISE_FLOOR) {
          utterEnergyRef.current.sum += rms;
          utterEnergyRef.current.count += 1;
          // Acoustic pitch on the same voiced frames — no extra latency. The
          // manual "I'm speaking" toggle anchors the agent's pitch cluster.
          pitchSepRef.current.pushFrame(
            detectF0(input, ctx.sampleRate),
            agentSpeakingRef.current
          );
        }
        // Live meter (same RMS): scale so normal speech fills most of the
        // bar, then EMA-smooth so it glides instead of flickering.
        const lvl = Math.min(1, rms / 0.2);
        micLevelRef.current = micLevelRef.current * 0.6 + lvl * 0.4;
        setMicLevel(micLevelRef.current);
        try {
          ws.send(
            JSON.stringify({
              message_type: "input_audio_chunk",
              audio_base_64: floatTo16BitPCMBase64(input),
              sample_rate: sr,
            })
          );
          sentChunks += 1;
          if (sentChunks === 1 || sentChunks % 100 === 0) {
            // eslint-disable-next-line no-console
            console.info(
              `[live-coaching] sent ${sentChunks} audio chunks @ ${Math.round(ctx.sampleRate)}Hz`
            );
          }
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn("[live-coaching] audio send failed", err);
        }
      };

      // Track whether the socket ever opened. A close WITHOUT a prior open = the handshake itself failed,
      // and the browser's onerror event is intentionally opaque (no code/reason for security). The CLOSE
      // code is the only real signal, so surface it to the rep — otherwise "Realtime connection error" is a
      // black box on a phone with no console (2026-08-14: backend proven healthy from the server, so a
      // browser-only failure needs its close code to diagnose).
      let wsOpened = false;
      ws.onopen = () => {
        wsOpened = true;
        // Refill the reconnect budget only once the socket proves STABLE (stays open RECONNECT_STABLE_MS).
        // Resetting it the instant it opens let an open-then-instant-drop provider loop forever, minting a
        // fresh token each cycle (2026-08-21 capture audit). The timer is cleared on close/teardown, so a
        // socket that drops before it fires does NOT refill the budget.
        if (stableTimerRef.current) clearTimeout(stableTimerRef.current);
        stableTimerRef.current = setTimeout(() => {
          reconnectAttemptsRef.current = 0;
        }, RECONNECT_STABLE_MS);
        // eslint-disable-next-line no-console
        console.info("[live-coaching] ws OPEN");
        setStatus("live");
      };
      ws.onerror = (ev) => {
        // eslint-disable-next-line no-console
        console.warn("[live-coaching] ws ERROR", ev);
        // Generic fallback only — the onclose below refines it with the actual close code. onerror carries
        // no usable detail in browsers, so we never rely on it for the cause.
        setError("Realtime connection error.");
        setStatus("error");
      };
      ws.onclose = (ev) => {
        // eslint-disable-next-line no-console
        console.warn(
          `[live-coaching] ws CLOSE code=${ev.code} reason=${ev.reason || "(none)"}`
        );
        if (!wsOpened) {
          // Never opened. If this was a RECONNECT attempt (the socket failed its handshake — the common 1006
          // on a flaky network), keep working the retry ladder instead of giving up after one try. Only a
          // FRESH-start handshake failure (or an exhausted reconnect) surfaces the honest error below.
          if (isReconnect && scheduleReconnect()) return;
          // Name the exact close code so the rep can report it and we can pinpoint the cause (1006 =
          // network/dropped/blocked, 1008/4401 = auth/policy, 1011 = server) instead of guessing from an
          // opaque "connection error." The recording is still saving locally, so always point at the upload
          // fallback (§3.4 — honest error + a way forward).
          const detail = ev.reason ? ` — ${ev.reason}` : "";
          setError(
            `Realtime connection couldn't start (code ${ev.code}${detail}). Your recording is still saving — you can upload it below to get your transcript.`
          );
          setStatus("error");
          return;
        }
        // Opened then closed = a mid-session drop. AUTO-RECONNECT: re-run start() with the transcript AND the
        // running recorder/mic preserved — fresh token + socket + audio graph — so capture RESUMES instead of
        // dying. Bounded (MAX_RECONNECTS consecutive) with linear backoff; never after an intentional stop.
        if (scheduleReconnect()) return;
        // Exhausted reconnects couldn't recover the STT connection. Fail LOUD — the rep otherwise just sees the
        // session go quiet with no idea capture stopped. The recorder is still running, so their audio is
        // saving; point them at Stop + the upload fallback to recover the transcript. (Don't fire on an
        // intentional stop/unmount — that path sets stoppedRef.)
        if (!stoppedRef.current && !unmountedRef.current) {
          setError(
            "Live transcription dropped and couldn't reconnect. Your audio is still recording — tap Stop to save it, then upload below to get your transcript."
          );
          setStatus("error");
        } else {
          setStatus((prev) => (prev === "live" ? "idle" : prev));
        }
      };
      ws.onmessage = (ev) => {
        let msg: { message_type?: string; text?: string };
        try {
          msg = JSON.parse(typeof ev.data === "string" ? ev.data : "");
        } catch (err) {
          // F3: a malformed frame is skipped, but named — not silent.
          // eslint-disable-next-line no-console
          console.warn("[live-coaching] unparseable ws message", err);
          return;
        }
        // Diagnosis: log everything that ISN'T a routine partial, so
        // errors / session_started / unexpected types are visible.
        if (msg.message_type !== "partial_transcript") {
          // eslint-disable-next-line no-console
          console.info(
            "[live-coaching] ws msg:",
            msg.message_type ?? "(no type)",
            typeof ev.data === "string" ? ev.data.slice(0, 250) : ""
          );
        }
        if (msg.message_type === "partial_transcript") {
          setPartial(msg.text ?? "");
          // Build 3 — mark when this utterance began (first partial after the
          // last commit) so a commit can measure its speaking duration.
          if (utteranceStartRef.current === null && (msg.text ?? "").trim()) {
            utteranceStartRef.current = Date.now();
          }
        } else if (msg.message_type === "committed_transcript_with_timestamps") {
          // The timestamps for the line JUST committed (sent after it; no id links them, only order — ElevenLabs
          // realtime event reference). Attach the measured end to the newest turn with the same text, if it has
          // not been flushed yet; otherwise that line keeps its estimate. NEVER a new turn: before include_timestamps
          // this branch did not exist, and treating both events as commits would add every line twice.
          const text = (msg.text ?? "").trim();
          const turns = turnsRef.current;
          for (let i = turns.length - 1; i >= Math.max(0, turns.length - 3); i--) {
            const t = turns[i];
            if (t && t.source !== "call-audio" && !t.endedAt && t.text === text) {
              const endedAt = measuredEndedAt(t.spokenAt, (msg as { words?: unknown }).words);
              if (endedAt) {
                turnsRef.current = [...turns.slice(0, i), { ...t, endedAt }, ...turns.slice(i + 1)];
                setTurns(turnsRef.current);
              }
              break;
            }
          }
        } else if (msg.message_type === "committed_transcript") {
          const text = (msg.text ?? "").trim();
          setPartial("");
          // Close out the utterance's loudness, whether or not there's text.
          const acc = utterEnergyRef.current;
          const energy = acc.count > 0 ? acc.sum / acc.count : 0;
          utterEnergyRef.current = { sum: 0, count: 0 };
          // Smart auto-release of a stuck "I'm speaking" lock (founder 2026-08-21): decide it BEFORE the
          // pitch buffer is closed. labelTurn(agentSpeaking?"agent") ANCHORS this turn's pitch to the agent
          // cluster — if the lock was left ON and it's actually the customer, that anchor poisons the
          // cluster. The release is driven by the LOCK-INDEPENDENT content tell (shouldReleaseLock, the
          // single source per §2.2 — composeProvisional below consumes the resolved lock, never re-derives),
          // so it's known before we touch the pitch buffer.
          const wasLocked = agentSpeakingRef.current;
          const contentGuess = guessSpeakerFromContent(text);
          const releaseLock = shouldReleaseLock(wasLocked, contentGuess);
          if (releaseLock) {
            // The customer plainly spoke while the lock was held → the rep forgot to tap off. Release now so
            // THIS turn and the ones after attribute normally instead of every turn inheriting "agent".
            agentSpeakingRef.current = false;
            setAgentSpeaking(false);
            if (lockWarnTimerRef.current) {
              clearTimeout(lockWarnTimerRef.current);
              lockWarnTimerRef.current = null;
            }
            setLockHeldWarning(false);
            playToggleBeep(false); // falling tone = the rep hears the release, eyes-free
            // eslint-disable-next-line no-console
            console.info("[live-coaching] auto-released 'I'm speaking' — unambiguous customer content while held");
          }
          const locked = wasLocked && !releaseLock;
          // Close out the utterance's pitch too — clears the buffer every commit (matching the energy
          // reset) so frames don't bleed across turns. When the rep holds "I'm speaking" this turn is
          // ground-truth agent, so the agent cluster is updated directly, never the nearest (audit F5) —
          // unless we just auto-released, in which case it's attributed like any unlocked turn.
          const pitch = pitchSepRef.current.labelTurn(locked ? "agent" : undefined);
          if (!text) {
            // An empty commit (noise burst) still ENDS the current utterance — clear the per-utterance
            // start so the NEXT turn measures pace from its OWN first partial, not across this gap (audit
            // 2026-07-09: a stale start inflated durationSec → WPM too low → pace spikes silently missed).
            utteranceStartRef.current = null;
            return;
          }
          // Accuracy measurement (§4/§3.6): when the rep has confirmed "I'm
          // speaking" (ground truth = agent), compare what the AUTO verdict
          // WOULD have guessed — so separation accuracy is a watchable number,
          // not a hunch. Pure read; volumeVerdict doesn't mutate.
          if (locked) {
            const autoGuess = volumeVerdict(
              energy,
              agentLevelRef.current,
              customerLevelRef.current
            ).speaker;
            sepTotalRef.current += 1;
            if (autoGuess === "agent") sepAgreeRef.current += 1;
            if (pitch.speaker === "agent") pitchAgreeRef.current += 1;
            // eslint-disable-next-line no-console
            console.info(
              `[live-coaching] speaker-sep accuracy vol=${sepAgreeRef.current}/${sepTotalRef.current} pitch=${pitchAgreeRef.current}/${sepTotalRef.current} (vol=${autoGuess} pitch=${pitch.speaker}@${pitch.confidence.toFixed(2)} vs truth=agent)`
            );
          }
          // Proximity verdict (instant, content-independent) — the provisional
          // label AND the prior fed to the content classifier. When locked, the
          // toggle is passed as ground truth so it LABELS this turn agent AND
          // anchors the rep's level (§1 close-the-loop). Re-attribution below
          // is skipped when locked — the rep's explicit signal beats the guess.
          const v = volumeVerdict(
            energy,
            agentLevelRef.current,
            customerLevelRef.current,
            locked ? "agent" : null
          );
          agentLevelRef.current = v.agentLevel;
          customerLevelRef.current = v.customerLevel;
          // Compose the provisional label (§A16) LIVE and zero-latency, using
          // BOTH content and voice: the manual toggle wins when locked; else an
          // OBVIOUS content tell (guessSpeakerFromContent — instant, no network) wins,
          // because content is the reliable in-person signal; else a confident
          // pitch cluster (once anchored, audit F2); else loudness. The LLM
          // /attribute below refines the non-obvious cases — it gets the VOICE
          // hint and reasons on content itself, so both signals inform it too.
          const pitchTrusted =
            pitchSepRef.current.isAnchored() && pitch.confidence >= PITCH_TRUST;
          // Voice-only signal — passed to the LLM /attribute as its tiebreaker.
          const voiceHint: TranscriptSpeaker =
            pitchTrusted && pitch.speaker ? pitch.speaker : v.speaker;
          // contentGuess is computed above (it drives the smart auto-release before the pitch anchor).
          // Video A/B (founder 2026-07-06 → mic-only v1): a video call's mic is
          // AGENT-ONLY — the prospect is on the far end of the call, not in the
          // mic. composeProvisional applies that as a HARD override (isVideo →
          // rep, never fabricate a prospect turn from content/loudness; §3.4,
          // the audit's Layer-A flag). Prospect-side cues can't fire mic-only;
          // the rep-delivery cues (stress, on-demand, stall) do — matching the
          // "the coach hears your side" disclosure on the surface.
          // A phone call is like video here: the mic hears the rep only (sessionContext.micHearsRepOnly) — unless the
          // call is on speaker next to this computer, when the mic hears both and the split runs as in person.
          const isVideo = micIsRepOnly(contextRef.current, micHearsBothRef.current);
          const composed = composeProvisional({
            locked,
            content: contentGuess,
            pitch: pitch.speaker,
            pitchTrusted,
            loudness: v.speaker,
            isVideo,
          });
          const provisional: TranscriptSpeaker = composed.speaker;
          const attrSource = composed.source;
          const priorSpeaker =
            turnsRef.current[turnsRef.current.length - 1]?.speaker ?? "agent";
          const index = turnsRef.current.length;
          turnsRef.current = [
            ...turnsRef.current,
            // Video: pending:false — the label is final (agent), no /attribute
            // refine is coming. In-person: pending until the LLM settles it.
            // source (0236) records WHY this label was chosen (manual lock / video / content / pitch / loudness)
            // so an all-"agent" collapse is diagnosable afterward instead of indistinguishable from a real call.
            // spokenAt = this utterance's START (utteranceStartRef, epoch ms) so the after-pitch pace metric
            // (agentWpm/speedScore) and the call timeline get real per-turn timing; without it agentWpm is null
            // for every session and the "speed" skill reads "not enough sessions yet" forever (9/2 meeting fix).
            {
              text,
              speaker: provisional,
              pending: !locked && !isVideo,
              source: attrSource,
              spokenAt: new Date(utteranceStartRef.current ?? Date.now()).toISOString(),
            },
          ];
          setTurns(turnsRef.current);
          // eslint-disable-next-line no-console
          console.info(
            `[live-coaching] turn #${index + 1} committed (energy=${energy.toFixed(4)} vol=${v.speaker} pitch=${pitch.speaker}@${pitch.confidence.toFixed(2)} content=${contentGuess ?? "-"} → ${provisional} [src=${attrSource}]): "${text.slice(0, 80)}"`
          );
          // A new commit cancels any pending cue (the salesperson didn't
          // wait for it).
          if (cueTimerRef.current) clearTimeout(cueTimerRef.current);
          cueScheduledAtCommitRef.current = -1;
          // L2 RESPONSE TIME: when the content is an OBVIOUS prospect turn, start
          // the cue clock NOW — don't wait for the /attribute round-trip. We
          // already know the prospect just spoke; the LLM only confirms it. This
          // removes the classifier latency from the cue on the common case.
          if (
            !isVideo &&
            shouldScheduleCueAtCommit({
              locked,
              contentGuess,
              autoCoach: autoCoachRef.current,
            })
          ) {
            cueScheduledAtCommitRef.current = index;
            // Fix A: stamp the turn-end NOW (the commit) so the cue's measured
            // end-to-end latency includes the settle wait, not just llm+tts.
            const turnEndedAt = performance.now();
            cueTimerRef.current = setTimeout(
              () => void invokeCue(false, false, undefined, turnEndedAt),
              TURN_SETTLE_MS
            );
          }
          // The LLM /attribute refines the label + gates the cue for the
          // non-obvious turns — IN-PERSON ONLY. Video is mic-only agent: there
          // is no prospect to distinguish, so we skip the round-trip entirely.
          if (!locked && !isVideo) void classifyTurn(index, text, priorSpeaker, voiceHint);

          // Build 3 — MEASURED stress on the rep's OWN turns. Close out this
          // utterance's speaking duration (first partial → this commit) and,
          // for an agent turn, measure filler density + pace vs the rep's own
          // baseline. A spike fires a SHORT steadying cue — still cooldown-
          // gated + brain-decided (§3.3), never spam. (§3.4 — pace is an
          // approximation from wall-clock duration, not word timestamps.)
          const uttStart = utteranceStartRef.current;
          utteranceStartRef.current = null;
          // Rep-delivery stress (filler/pace). In video every captured turn IS
          // the rep (mic-only), so measure all of them; in-person, only turns
          // attributed to the rep by the COMPOSED read (content > pitch > loudness).
          // Bug fix (audit 2026-07-09): this gated on `v.speaker` (loudness ONLY),
          // so when content/pitch overrode loudness — the exact case attribution
          // exists for — a steadying "you sound nervous" cue fired at the rep for
          // the CUSTOMER's fillers, and skewed the confidence read. Use `provisional`.
          if (isVideo || provisional === "agent") {
            const fillerSpike = isFillerSpike(text);
            let paceSpike = false;
            if (uttStart !== null) {
              const durationSec = (Date.now() - uttStart) / 1000;
              const wpm = turnWpm(text, durationSec);
              if (wpm !== null) {
                // Judge against the PRIOR baseline, then fold this turn in.
                paceSpike = isPaceSpike(wpm, paceBaselineRef.current);
                paceBaselineRef.current = updatePaceBaseline(
                  paceBaselineRef.current,
                  wpm
                );
              }
            }
            if (
              (fillerSpike || paceSpike) &&
              autoCoachRef.current &&
              Date.now() - lastStressCueAtRef.current >= STRESS_COOLDOWN_MS
            ) {
              // Throttle on ATTEMPT (F2) — one nudge per episode, bounds LLM
              // cost even when the brain then chooses to stay silent.
              lastStressCueAtRef.current = Date.now();
              void invokeCue(false, false, { fillerSpike, paceSpike });
            }
            // Build 4 — record this rep turn's flags in the rolling window.
            recentStressRef.current = [
              ...recentStressRef.current,
              { filler: fillerSpike, pace: paceSpike },
            ].slice(-6);
          }

          // Build 4 — refresh the confidence read on EVERY turn (talk-ratio
          // shifts on customer turns too). Coarse + signal-based (§3.6/§4).
          {
            const recent = turnsRef.current.slice(-10);
            let repW = 0;
            let custW = 0;
            for (const t of recent) {
              const w = t.text.trim() ? t.text.trim().split(/\s+/).length : 0;
              if (t.speaker === "agent") repW += w;
              else if (t.speaker === "customer") custW += w;
            }
            const conf = computeConfidence({
              recentStress: recentStressRef.current,
              repWords: repW,
              customerWords: custW,
              // Video is mic-only: the prospect isn't in the mic, so talk-share
              // is unmeasurable (custW is always 0) — don't let it read as a
              // false "over-talking" (§1.5 ripple of the video attribution gate).
              // ...unless the call's own audio is being transcribed: then the prospect IS heard (callAudio.ts).
              customerAudible: !isVideo || callAudioLiveRef.current,
            });
            confidenceRef.current = conf;
            setConfidence(conf);
          }

          // Pitch-anchor nudge (founder 2026-07-06): IN-PERSON only — video is
          // mic-only agent, there is no voice split to sharpen. When the last
          // few UNLOCKED turns keep separating with low confidence AND the rep
          // hasn't grounded the split with the manual anchor, surface a hint to
          // tap "I'm speaking". One tap anchors the agent cluster and sharpens
          // the whole split. §3.3 — we GUIDE (show the hint); the rep acts. It
          // self-clears once anchored (isAnchored) or confidence recovers.
          if (!isVideo) {
            if (!locked) {
              recentPitchConfRef.current = [
                ...recentPitchConfRef.current,
                pitch.confidence,
              ].slice(-PITCH_HINT_MIN_TURNS);
            }
            const hint = shouldNudgeAnchor({
              anchored: pitchSepRef.current.isAnchored(),
              recentConfidences: recentPitchConfRef.current,
              lowThreshold: PITCH_HINT_LOW_CONF,
              minTurns: PITCH_HINT_MIN_TURNS,
            });
            if (hint !== anchorHintRef.current) {
              anchorHintRef.current = hint;
              setAnchorHint(hint);
            }
          } else if (anchorHintRef.current) {
            anchorHintRef.current = false;
            setAnchorHint(false);
          }
          // Speech happened → reset the stall timer. After STALL_MS of
          // silence, consult the brain with the stall flag — it reads the
          // last AGENT turn and is the AUTHORITATIVE guard on the sacred
          // post-close silence (audit F1, 2026-07-01).
          //
          // The lastPhaseRef check below is ONLY a cheap best-effort
          // pre-filter, NOT the protection: lastPhaseRef is written solely
          // on customer turn-ends (invokeCue), so after an agent close the
          // customer hasn't answered yet it is stale (not "close") and this
          // check passes — the brain is what actually holds the silence.
          // We deliberately do NOT also suppress on "agent spoke last":
          // that would kill the legitimate lull-nudge (a stall with no
          // pending ask), which is the tester's SPEAK case. Only content —
          // the brain — can tell a close from a coachable lull.
          if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
          stallTimerRef.current = setTimeout(() => {
            if (autoCoachRef.current && lastPhaseRef.current !== "close") {
              void invokeCue(false, true);
            }
          }, STALL_MS);
        }
      };
    } catch (err) {
      // The browser's own words ("Failed to fetch", a JSON parse error from an answer cut off) are not a sentence a
      // person can act on (2026-12-24); errorText keeps a real sentence and says the rest plainly.
      setError(errorText(err, "Couldn't start live coaching. Try again."));
      // A failure DURING a reconnect (e.g. the realtime-token endpoint 503s under load, or getUserMedia
      // hiccups) must NOT latch the session dead — stop() sets stoppedRef=true and permanently disables
      // reconnect. Schedule another bounded attempt instead so a transient hiccup on the retry doesn't end
      // the call (the "drops and stays dropped" bug). Only when it's NOT a reconnect, or the budget is spent,
      // do we stop() cleanly (which finalizes whatever transcript was captured).
      if (isReconnect && scheduleReconnect()) return;
      setStatus("error");
      stop();
    }
    // `status` intentionally omitted: the only read was the stale onclose check,
    // now replaced by the functional setStatus form. Keeping it here would
    // recreate `start` on every status transition for no benefit.
  }, [invokeCue, stop, classifyTurn, teardownMedia, teardownForReconnect, flushSegments, sessionId, freeCallAudio]);

  const updateMode = useCallback((m: CueMode) => {
    modeRef.current = m;
    setMode(m);
  }, []);

  const setAutoCoach = useCallback((on: boolean) => {
    autoCoachRef.current = on;
    setAutoCoachState(on);
    if (!on && cueTimerRef.current) clearTimeout(cueTimerRef.current);
  }, []);

  const clearRecording = useCallback(() => setRecordingBlob(null), []);

  // Cleanup on UNMOUNT (bug fix, 2026-07-06 read-audit): the hook had no
  // useEffect at all, so navigating away mid-session without pressing Stop left
  // the MIC ON with no visible session (a privacy + resource leak), plus an open
  // socket + AudioContext + live timers. Free everything via refs (always
  // current) on unmount. Empty deps → runs once, on teardown.
  useEffect(() => {
    // (Re)mount: clear the cancel flag so a remount (incl. React strict-mode double-invoke)
    // isn't permanently wedged into the "unmounted" branch of start().
    unmountedRef.current = false;
    // Tab-close / hide / nav-away is where the old batch-on-Stop lost everything (no unload handler existed).
    // Beacon the remaining un-flushed turns (incl. still-pending) so the transcript survives — sendBeacon is
    // delivered by the browser even as the page unloads. visibilitychange→hidden covers mobile/background.
    const beaconFlush = () => flushSegments(true, true);
    const onVisibility = () => { if (typeof document !== "undefined" && document.visibilityState === "hidden") beaconFlush(); };
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", beaconFlush);
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      // Signal any in-flight start() to abort after its current await, THEN free whatever is
      // already in the refs. Freeing from refs alone missed resources start() acquires AFTER an
      // await (the mic-prompt window) — the flag closes that gap.
      unmountedRef.current = true;
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", beaconFlush);
        document.removeEventListener("visibilitychange", onVisibility);
      }
      beaconFlush(); // nav-away without Stop: beacon whatever's still un-flushed before teardown
      teardownMedia();
    };
  }, [teardownMedia, flushSegments]);

  // Keep startRef pointing at the latest start() so ws.onclose can trigger an auto-reconnect without a
  // circular useCallback dependency (start ⇄ onclose). Ref indirection resolves start at call time.
  useEffect(() => {
    startRef.current = () => void start();
  }, [start]);

  // Toggle the manual "agent is speaking" lock (single earbud tap / button).
  const toggleAgentSpeaking = useCallback(() => {
    const next = !agentSpeakingRef.current;
    agentSpeakingRef.current = next;
    setAgentSpeaking(next);
    // Stuck-lock nudge (founder 2026-08-21): arm a warning when the lock goes ON so a rep who forgets to
    // tap it OFF is prompted before it collapses many customer turns; clear it whenever the lock goes OFF.
    if (lockWarnTimerRef.current) {
      clearTimeout(lockWarnTimerRef.current);
      lockWarnTimerRef.current = null;
    }
    if (next) {
      lockWarnTimerRef.current = setTimeout(() => setLockHeldWarning(true), LOCK_WARN_MS);
    } else {
      setLockHeldWarning(false);
    }
    // Audible confirmation to the earphones — distinct rising (ON) / falling
    // (OFF) tone so the rep knows the state without seeing the screen.
    playToggleBeep(next);
  }, []);

  // Six-hour cap (Gong F5.7): a call still RECORDING at six hours stops, and says so (the not-recording banner shows
  // it). Armed on the recorder, not on "live" (review 2026-11-27): a dropped call in "error" keeps recording.
  useEffect(() => {
    if (!audioCapturing) return;
    if (!callLiveAtRef.current) callLiveAtRef.current = Date.now();
    const t = setTimeout(() => {
      stop();
      setError(CALL_CAP_MESSAGE);
    }, msUntilCap(callLiveAtRef.current, Date.now()));
    return () => clearTimeout(t);
  }, [audioCapturing, stop]);

  return {
    agentSpeaking,
    toggleAgentSpeaking,
    lockHeldWarning,
    anchorHint,
    recordingBlob,
    clearRecording,
    transcriptSaved,
    finalizing,
    micLevel,
    status,
    audioCapturing,
    callAudio,
    prospectPartial,
    turns,
    partial,
    currentCue,
    cueMarked,
    markCueUsed,
    cueStatus,
    cueSummary,
    phase,
    confidence,
    observing,
    observeUntil,
    autoCoach,
    setAutoCoach,
    mode,
    setMode: updateMode,
    error,
    recordingDeleted,
    start,
    stop,
    requestCue,
  };
}
