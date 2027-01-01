"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Headphones } from "lucide-react";
import { holdForRecording } from "@/lib/recordingHold";
import { LiveTipBox } from "./LiveTipBox";

/**
 * Listen in on a live call (C-CI-34, 2026-12-26), about 15 seconds behind it. The rep's recorder uploads a chunk of
 * audio every 15 seconds; this plays them in order through Media Source as they arrive, starting near the newest, and
 * checks for more every 5 seconds. Shown to someone watching another rep's live remote call; the route decides whether
 * they may hear it, as the call's own read decides whether they may see its transcript.
 */
type State =
  | { kind: "idle" }
  | { kind: "starting"; catching?: number; mb?: number; busy?: boolean }
  // Supervisor round 64: "waiting" is before any audio is stored; "waiting" on playing is a browser that wouldn't start
  // the audio it has loaded by itself; "ending" is a call that ended while its last seconds still play.
  | { kind: "waiting"; busy?: boolean }
  | { kind: "playing"; waiting: boolean; stalled?: boolean; gap?: boolean; busy?: boolean }
  | { kind: "ending"; line: string }
  | { kind: "stopped"; line: string; alert: boolean; noRetry?: boolean };

const POLL_MS = 5_000;
// Polls in a row that fail before listening stops and says so (a passing blip is retried quietly).
const MAX_MISSES = 3;
// How far behind the newest audio received playback starts.
const EDGE_S = 2;
// Audio more than this far behind what plays is dropped from the buffer: a browser holds only a few minutes of audio
// (Chrome about 12 MB), and a long call would otherwise stop with the buffer full.
const KEEP_S = 30;
// Checks with no stored audio before listening stops and says so (supervisor round 64: it waited forever, telling the
// listener to press a play button with nothing loaded behind it). 9 checks 5 s apart: 45 s.
export const NO_AUDIO_CHECKS = 9;
// How long to wait after a "too many requests" before reading on.
const RATE_WAIT_MS = 20_000;
// No new audio for this long on a call still in progress is said (cross-exam round 64: a lost chunk, or a rep whose
// recording stopped, left the listener in silence with nothing on screen).
const STALL_MS = 60_000;
export const STALL_LINE = "No new audio has reached EloState for a minute: the rep's recording may have stopped, or part of it was lost. Still checking.";
// No new audio for this long stops listening and says why (cross-exam round 65: a chunk lost for good leaves the count
// stuck below it, so nothing after it can ever play; it polled every 5 s for the rest of the call, holding the update).
const STALL_STOP_MS = 180_000;
export const STALL_STOP_LINE =
  "Listening stopped: no new audio has reached EloState for 3 minutes, so the rep's recording may have stopped or part of it was lost. Listen again to check once more.";
// Supervisor round 65: a hole in the stored audio (a chunk that hasn't reached EloState yet, while later ones have) is
// said as that, not as the rep's recording having stopped; the rep's recorder keeps sending a chunk until it lands.
export const GAP_LINE =
  "Part of this call's audio hasn't reached EloState yet, so listening is held where it's missing. The rep's recorder keeps sending it; the rest plays once it arrives.";
// The rep's recorder keeps sending a missing chunk for about ten minutes (chunkRetry.ts), so a stop here is not final
// (supervisor round 66: it said listening could not go past it, and Listen again later did).
export const GAP_STOP_LINE =
  "Listening stopped: part of this call's audio still hasn't reached EloState, and live listening can't go past it until it does. The rep's recorder keeps sending it for a few minutes more: Listen again then to check.";
export const NO_START_LINE =
  "The start of this call's audio hasn't reached EloState, and live listening has to begin there. The rep's recorder keeps sending it for a few minutes more: Listen again then to check.";
export const UNSUPPORTED_LINE = "This browser can't play the call while it is live. Its recording plays on this page once the call ends.";
// Supervisor round 67: a run of 429s is said as EloState being busy, timed from the first 429 in the run, never as the
// rep's recording having stopped (the stall lines are for time with no new audio while EloState answers).
export const BUSY_LINE = "EloState is busy right now, so this call's audio is arriving late. Still trying; nothing is wrong with the rep's recording.";
export const BUSY_STOP_LINE =
  "Listening stopped: EloState has been too busy to send this call's audio for 3 minutes. Listen again in a minute.";
/** A connecting or waiting listen marked busy; any other state is left as it is. */
const busyBeforeAudio = (s: State): State => (s.kind === "starting" || s.kind === "waiting" ? { ...s, busy: true } : s);
export const FULL_LINE = "Listening stopped: this browser had no room for more of the call's audio. Listen again to hear the call as it is now.";

/** Where the next read starts: the route's X-Next-Seq for a batch, else the chunk after this one. */
export const nextSeq = (r: Response, seq: number) => {
  const n = Number(r.headers.get("X-Next-Seq"));
  return Number.isInteger(n) && n > seq ? n : seq + 1;
};

/** A browser's SourceBuffer is full (Chrome holds about 12 MB of audio). */
// A DOMException is not always an Error (jsdom's is not), so its name is read as it comes.
const isQuota = (e: unknown) => !!e && typeof e === "object" && ((e as { name?: unknown }).name === "QuotaExceededError" || (e as { message?: unknown }).message === "quota");
export const NO_AUDIO_LINE = "No audio from this call has reached EloState yet, so it can't be played live. Listen again to check once more.";

/** The type a SourceBuffer needs: a recorder's "audio/webm" carries no codec, and Chrome records Opus. */
export function mediaTypeFor(contentType: string): string {
  const t = contentType.trim().toLowerCase();
  if (t.includes("codecs=")) return contentType.trim();
  if (t.startsWith("audio/webm") || t.startsWith("video/webm")) return 'audio/webm; codecs="opus"';
  if (t.startsWith("audio/mp4") || t.startsWith("video/mp4")) return 'audio/mp4; codecs="mp4a.40.2"';
  return contentType.trim();
}

// Runs one SourceBuffer change and waits for it to finish.
const settle = (sb: SourceBuffer, act: () => void) =>
  new Promise<void>((resolve, reject) => {
    const done = () => { sb.removeEventListener("updateend", done); sb.removeEventListener("error", fail); resolve(); };
    const fail = () => { sb.removeEventListener("updateend", done); sb.removeEventListener("error", fail); reject(new Error("append failed")); };
    sb.addEventListener("updateend", done);
    sb.addEventListener("error", fail);
    try {
      act();
    } catch (e) {
      // A change refused outright (a full buffer throws QuotaExceededError) leaves no listener behind (cross-exam round 64).
      sb.removeEventListener("updateend", done);
      sb.removeEventListener("error", fail);
      reject(e);
    }
  });

// A refusal the route explains (ended, cut, not accessible) stops listening with its sentence.
const refusal = async (r: Response): Promise<string> => {
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (r.status === 401) return "Your sign-in has ended. Sign in again to listen.";
  return j.error ?? "Couldn't listen to this call.";
};

const NOTE_FAILED_LINE =
  "Listening didn't start: EloState couldn't put it on the call for its rep to see, and a call isn't played without that. Listen again to retry.";

/**
 * `live` is false once the call's page sees the call is no longer in progress: listening already under way carries on to
 * its end and closing sentence, and nothing new is offered (cross-exam round 65).
 */
export function LiveListen({ sessionId, live = true }: { sessionId: string; live?: boolean }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  // Read after mount (the page is first drawn on the server, which has no window).
  const [canPlay, setCanPlay] = useState(true);
  useEffect(() => setCanPlay(typeof window !== "undefined" && !!window.MediaSource), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Everything a listening run owns, so Stop, an unmount or a restart tears down exactly that run.
  const userStopped = useRef(false);
  const run = useRef<{ id: number; ms: MediaSource | null; sb: SourceBuffer | null; url: string | null; next: number; timer: ReturnType<typeof setTimeout> | null; misses: number; type: string; started: boolean; empty: number; lastNew: number; gap: boolean; read: number; busySince: number | null } | null>(null);
  const runId = useRef(0);
  const base = `/api/coach/remote/${encodeURIComponent(sessionId)}/live-audio`;

  const teardown = useCallback(() => {
    const r = run.current;
    run.current = null;
    if (!r) return;
    if (r.timer) clearTimeout(r.timer);
    try {
      if (r.ms && r.ms.readyState === "open") r.ms.endOfStream();
    } catch {
      /* already closed */
    }
    if (r.url) URL.revokeObjectURL(r.url);
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.removeAttribute("src");
    }
  }, []);
  useEffect(() => teardown, [teardown]);

  const stop = useCallback((line: string, alert: boolean, noRetry = false) => {
    teardown();
    setState({ kind: "stopped", line, alert, noRetry });
  }, [teardown]);

  // The call ended (409) after its audio started playing: no more checks, and what is already loaded plays to its end
  // before the sentence shows (supervisor round 64: the close was cut off mid-sentence).
  const finish = useCallback((line: string) => {
    const r = run.current;
    if (!r) return;
    if (r.timer) clearTimeout(r.timer);
    r.timer = null;
    try {
      if (r.ms && r.ms.readyState === "open") r.ms.endOfStream();
    } catch {
      /* already closed */
    }
    const a = audioRef.current;
    if (!a || a.paused || a.ended) return stop(line, false);
    setState({ kind: "ending", line });
  }, [stop]);

  // Cross-exam round 66: reading a refusal's body is an await, so the run may have been stopped or replaced by the time
  // it arrives; its sentence is acted on only for the run that asked.
  const refuse = useCallback(async (id: number, r: Response, act: (line: string) => void) => {
    const line = await refusal(r);
    if (run.current?.id === id) act(line);
  }, []);

  // Drops what is long past: behind what plays while it plays; behind the newest audio while catching up to it, or while
  // the player is paused or waits for a press (cross-exam round 64: a paused player was never trimmed, so its buffer
  // filled). Playing again from a dropped part jumps to the call as it is now (onPlay).
  const trim = useCallback(async (sb: SourceBuffer, started: boolean) => {
    if (sb.buffered.length === 0) return;
    const a = audioRef.current;
    const from = sb.buffered.start(0);
    const until = (started && a && !a.paused ? a.currentTime : sb.buffered.end(sb.buffered.length - 1)) - KEEP_S;
    if (until > from + KEEP_S) await settle(sb, () => sb.remove(from, until));
  }, []);

  const append = useCallback(async (sb: SourceBuffer, bytes: ArrayBuffer, started: boolean) => {
    try {
      await settle(sb, () => sb.appendBuffer(bytes));
    } catch (e) {
      if (!isQuota(e)) throw e;
      // Full: drop all but the newest seconds and try once more; still full is said as it is, never as a lost call.
      if (sb.buffered.length > 0) {
        const end = sb.buffered.end(sb.buffered.length - 1);
        const from = sb.buffered.start(0);
        if (end - EDGE_S > from) await settle(sb, () => sb.remove(from, end - EDGE_S)).catch(() => undefined);
      }
      try {
        await settle(sb, () => sb.appendBuffer(bytes));
      } catch (again) {
        throw isQuota(again) ? new Error("quota") : again;
      }
    }
    await trim(sb, started);
  }, [trim]);

  // A fresh Media Source for a recording that starts at chunk `from`, whose first chunk is already read.
  const open = useCallback(async (id: number, type: string, from: number, first: ArrayBuffer, next = from + 1): Promise<boolean> => {
    const a = audioRef.current;
    if (!a || run.current?.id !== id) return false;
    const r = run.current;
    if (r.timer) clearTimeout(r.timer);
    if (r.url) URL.revokeObjectURL(r.url);
    const ms = new MediaSource();
    const url = URL.createObjectURL(ms);
    r.ms = ms;
    r.url = url;
    r.sb = null;
    r.started = false;
    a.src = url;
    await new Promise<void>((res) => ms.addEventListener("sourceopen", () => res(), { once: true }));
    if (run.current?.id !== id) return false;
    const sb = ms.addSourceBuffer(type);
    sb.mode = "sequence";
    r.sb = sb;
    await append(sb, first, false);
    r.next = next;
    r.lastNew = Date.now();
    return true;
  }, [append]);

  // Cross-exam round 66: a 429 waits, and a limit that keeps answering 429 is said after a minute and stops after three
  // rather than holding the update for ever in silence. Supervisor round 67: timed from the first 429 of the unbroken
  // run (busySince, cleared by any other answer), and said as EloState being busy, not as a stalled recording.
  const busy = useCallback((r: NonNullable<typeof run.current>, id: number) => {
    const now = Date.now();
    r.busySince ??= now;
    const span = now - r.busySince;
    if (span >= STALL_STOP_MS) return stop(BUSY_STOP_LINE, false);
    if (r.started && span >= STALL_MS) setState((s) => ({ kind: "playing", waiting: s.kind === "playing" && s.waiting, busy: true }));
    // Cross-exam round 68: while a long call is still being caught up, the same minute is said as busy too.
    else if (span >= STALL_MS) setState(busyBeforeAudio);
    r.timer = setTimeout(() => void tickRef.current(id), RATE_WAIT_MS);
  }, [stop]);
  const tickRef = useRef<(id: number) => Promise<void>>(async () => undefined);
  const tick = useCallback(async (id: number) => {
    const r = run.current;
    if (!r || r.id !== id) return;
    try {
      const head = await fetch(base, { cache: "no-store" });
      if (run.current?.id !== id) return;
      if (head.status === 429) {
        // Too many requests on the count, as on a batch: not a failure; check again once the limit's minute has passed
        // (supervisor round 65: here it stopped, and Listen again began from the call's start).
        return busy(r, id);
      }
      if (!head.ok) {
        if (head.status >= 500) throw new Error("unavailable");
        if (head.status === 409 && r.started) return refuse(id, head, finish);
        return refuse(id, head, (line) => stop(line, head.status !== 409));
      }
      const { chunks, gap, ended, line } = (await head.json()) as { chunks?: number; gap?: boolean; ended?: boolean; line?: string };
      r.gap = gap === true;
      const endLine = line || "The call has ended.";
      // Read in batches (cross-exam round 64): the route joins the chunks from `seq` on and says where the next batch starts.
      for (let seq = r.next; seq < (chunks ?? 0); seq = r.next) {
        // A long call is read from its start before it plays: say how far along that is (supervisor round 65).
        // With how much has been read so far, since a long call is downloaded from its first second (supervisor round 66).
        if (!r.started && (chunks ?? 0) > 40) setState({ kind: "starting", catching: Math.round((seq / (chunks ?? 1)) * 100), mb: Math.round(r.read / 1e6) });
        const c = await fetch(`${base}?batch=1&seq=${seq}&until=${chunks}`, { cache: "no-store" });
        if (run.current?.id !== id) return;
        // The call has ended and its chunks are being put together into its recording: what's loaded plays out.
        if (ended && c.status === 404) break;
        if (!c.ok) {
          if (c.status === 429) {
            // Too many requests (catching up on a long call can reach the limit): not a failure; carry on from this chunk
            // once the limit's minute has had time to pass (supervisor round 64: it stopped, and Listen again began at 0).
            return busy(r, id);
          }
          r.busySince = null;
          if (c.status >= 500 || c.status === 404) throw new Error("unavailable");
          if (c.status === 409 && r.started) return refuse(id, c, finish);
          return refuse(id, c, (line) => stop(line, c.status !== 409));
        }
        const bytes = await c.arrayBuffer();
        if (run.current?.id !== id) return;
        r.read += bytes.byteLength;
        const next = nextSeq(c, seq);
        if (c.headers.get("X-Recording-Start") === "1") {
          // The rep's recorder restarted (a phone lock, a dropped microphone): its audio starts afresh here.
          if (!(await open(id, r.type, seq, bytes, next))) return;
        } else {
          await append(r.sb!, bytes, r.started);
          r.next = next;
          r.lastNew = Date.now();
          r.busySince = null;
        }
      }
      r.misses = 0;
      r.busySince = null; // a whole check ran with no 429 (cross-exam round 68: not on the count's 200 alone)
      const a = audioRef.current;
      if (ended && r.started) return finish(endLine);
      if (ended && !(r.sb && r.sb.buffered.length > 0)) return stop(endLine, false);
      if (a && r.sb && r.sb.buffered.length > 0 && !r.started) {
        // Start near the newest audio, so the listener hears the call as it is now rather than from its first minute.
        r.started = true;
        a.currentTime = Math.max(0, r.sb.buffered.end(r.sb.buffered.length - 1) - EDGE_S);
        try {
          await Promise.resolve(a.play());
        } catch {
          // A browser that will not start audio by itself: the player is shown, and its play button starts it.
          setState({ kind: "playing", waiting: true });
        }
      }
      if (run.current?.id === id) {
        if (ended) return finish(endLine);
        if (Date.now() - r.lastNew >= STALL_STOP_MS) return stop(r.gap ? GAP_STOP_LINE : STALL_STOP_LINE, false);
        const stalled = Date.now() - r.lastNew >= STALL_MS;
        setState((s) => ({ kind: "playing", waiting: s.kind === "playing" && s.waiting, stalled, gap: stalled && r.gap }));
        r.timer = setTimeout(() => void tick(id), POLL_MS);
      }
    } catch (e) {
      if (run.current?.id !== id) return;
      if (e instanceof Error && e.message === "quota") return stop(FULL_LINE, true);
      r.misses += 1;
      if (r.misses >= MAX_MISSES) return stop("Listening stopped: the call's audio couldn't be reached. Listen again to retry.", true);
      r.timer = setTimeout(() => void tick(id), POLL_MS);
    }
  }, [append, base, busy, finish, open, refuse, stop]);
  tickRef.current = tick;

  const start = async () => {
    userStopped.current = false;
    // No Media Source (iPhone Safari): said before anything is downloaded, with no retry that could never work
    // (supervisor round 65).
    if (typeof window === "undefined" || !window.MediaSource) return stop(UNSUPPORTED_LINE, false, true);
    teardown();
    const id = ++runId.current;
    setState({ kind: "starting" });
    run.current = { id, ms: null, sb: null, url: null, next: 0, timer: null, misses: 0, type: "", started: false, empty: 0, lastNew: Date.now(), gap: false, read: 0, busySince: null };
    // Review round 64: starting to listen is put on the call's record first, for its rep to see; the call isn't played
    // without it.
    const noted = await fetch(base, { method: "POST", cache: "no-store" }).catch(() => null);
    if (run.current?.id !== id) return;
    if (!noted) return stop(NOTE_FAILED_LINE, true);
    if (!noted.ok) return noted.status >= 500 ? stop(NOTE_FAILED_LINE, true) : refuse(id, noted, (line) => stop(line, noted.status !== 409));
    await check(id);
  };

  // Reads how much is stored and starts playing from the first chunk; with nothing stored yet, checks again shortly.
  const check = async (id: number) => {
    // A failed check while waiting is retried quietly, as it is once playing; three in a row stop (cross-exam round 64).
    const miss = () => {
      const r = run.current;
      if (!r || r.id !== id) return;
      r.misses += 1;
      if (r.misses >= MAX_MISSES) return stop("Listening stopped: the call's audio couldn't be reached. Listen again to retry.", true);
      r.timer = setTimeout(() => void check(id), POLL_MS);
    };
    // Before the first audio too, a limit that keeps answering 429 stops after 3 minutes of 429s, with a sentence
    // (cross-exam round 66 left this one open; supervisor round 67: timed from the run's first 429, as busy()).
    const busyCheck = () => {
      const r = run.current;
      if (!r || r.id !== id) return;
      const now = Date.now();
      r.busySince ??= now;
      if (now - r.busySince >= STALL_STOP_MS) return stop(BUSY_STOP_LINE, false);
      // Cross-exam round 68: said after a minute before the first audio too, not only "Connecting" until the stop.
      if (now - r.busySince >= STALL_MS) setState(busyBeforeAudio);
      r.timer = setTimeout(() => void check(id), RATE_WAIT_MS);
    };
    try {
      const head = await fetch(base, { cache: "no-store" }).catch(() => null);
      if (run.current?.id !== id) return;
      if (!head || head.status >= 500) return miss();
      if (head.status === 429) return busyCheck();
      if (!head.ok) return refuse(id, head, (line) => stop(line, head.status !== 409));
      run.current!.misses = 0;
      const { chunks, gap, ended, line } = (await head.json()) as { chunks?: number; gap?: boolean; ended?: boolean; line?: string };
      if (ended) return stop(line || "The call has ended.", false);
      if (!chunks) {
        // Nothing stored yet (the first 15 seconds are not saved): check again shortly, up to NO_AUDIO_CHECKS times.
        const r = run.current!;
        r.empty += 1;
        if (r.empty >= NO_AUDIO_CHECKS) return stop(gap ? NO_START_LINE : NO_AUDIO_LINE, false);
        setState({ kind: "waiting" });
        r.timer = setTimeout(() => void check(id), POLL_MS);
        return;
      }
      const first = await fetch(`${base}?batch=1&seq=0&until=${chunks}`, { cache: "no-store" }).catch(() => null);
      if (run.current?.id !== id) return;
      if (first?.status === 429) return busyCheck();
      if (first?.ok) run.current!.busySince = null;
      if (!first || first.status >= 500 || first.status === 404) return miss();
      if (!first.ok) return refuse(id, first, (line) => stop(line, first.status !== 409));
      const type = mediaTypeFor(first.headers.get("Content-Type") ?? "audio/webm");
      const MS = typeof window !== "undefined" ? window.MediaSource : undefined;
      if (!MS || !MS.isTypeSupported(type)) return stop(UNSUPPORTED_LINE, false, true);
      run.current!.type = type;
      const firstBytes = await first.arrayBuffer();
      run.current!.read += firstBytes.byteLength;
      if (!(await open(id, type, 0, firstBytes, nextSeq(first, 0)))) return;
      await tick(id);
    } catch (e) {
      // A browser with no room even for the first audio says that, not a general failure (cross-exam round 65).
      if (run.current?.id === id) stop(isQuota(e) ? FULL_LINE : "Couldn't start listening. Listen again to retry.", true);
    }
  };

  const listening = state.kind === "starting" || state.kind === "waiting" || state.kind === "playing" || state.kind === "ending";

  // Supervisor round 64: while listening, the page counts as a call in progress, so the automatic update waits for it
  // (VersionWatcher holds its reload while <body data-recording> is set) instead of cutting the listener off. The mark
  // is a shared hold (cross-exam round 65): giving it back lets the update go only once no recorder holds it either.
  useEffect(() => {
    if (!listening) return;
    const release = holdForRecording();
    // Supervisor round 66: an update waiting for this listen reloaded the page 1.5 s after it stopped, so the reason it
    // stopped could not be read. Only the listener's own Stop lets a held update go at once; otherwise it goes at its
    // next quiet check.
    return () => release({ announce: userStopped.current });
  }, [listening]);
  if (!live && state.kind === "idle") return null;
  return (
    <section aria-label="Listen in" className="rounded-2xl border border-default bg-base p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Headphones className="h-4 w-4 text-secondary" aria-hidden />
        <p className="text-sm font-semibold text-primary">Listen in</p>
        <p className="text-xs text-muted">About 15 seconds behind the call. You only listen: nobody on the call hears you. Its rep sees on this call that you listened. You hear what the rep&apos;s recorder hears: the customer too when the rep shared the call&apos;s tab or has the phone on speaker, otherwise only the rep.</p>
        {listening ? (
          <button type="button" onClick={() => { userStopped.current = true; stop("Stopped listening.", false); }} className="ml-auto rounded-lg border border-default px-2.5 py-1 text-xs text-primary">
            Stop
          </button>
        ) : !live || !canPlay || (state.kind === "stopped" && state.noRetry) ? null : (
          <button type="button" onClick={() => void start()} className="ml-auto rounded-lg bg-ember-400 px-2.5 py-1 text-xs font-semibold text-ink-950">
            {state.kind === "stopped" ? "Listen again" : "Listen"}
          </button>
        )}
      </div>
      <audio
        ref={audioRef}
        controls
        hidden={!listening}
        onPlaying={() => setState((s) => (s.kind === "playing" && s.waiting ? { kind: "playing", waiting: false } : s))}
        onEnded={() => { if (state.kind === "ending") stop(state.line, false); }}
        // Paused while the last seconds play: nothing more is coming, so it ends here rather than waiting for ever
        // (cross-exam round 65: "still playing" stayed up and held the update for as long as the page was open).
        onPause={() => { if (state.kind === "ending") stop(state.line, false); }}
        onPlay={() => {
          // Played again after a pause: from a part already dropped, or more than KEEP_S behind, it jumps to the call as it
          // is now, so "about 15 seconds behind" stays true (cross-exam round 64).
          const sb = run.current?.sb;
          const a = audioRef.current;
          if (!sb || !a || sb.buffered.length === 0) return;
          const end = sb.buffered.end(sb.buffered.length - 1);
          if (a.currentTime < sb.buffered.start(0) || end - a.currentTime > KEEP_S) a.currentTime = Math.max(0, end - EDGE_S);
        }}
        className="w-full"
      />
      {state.kind === "starting" && (
        <p role="status" className="text-xs text-secondary">
          {state.catching !== undefined
            ? `Catching up on the call from its start (${state.catching}%, ${state.mb ?? 0} MB read so far): live listening plays from its start's audio, so a long call is downloaded first.`
            : "Connecting to the call…"}
        </p>
      )}
      {!canPlay && state.kind === "idle" && <p role="status" className="text-xs text-secondary">{UNSUPPORTED_LINE}</p>}
      {state.kind === "waiting" && <p role="status" className="text-xs text-secondary">Waiting for the call&apos;s first audio…</p>}
      {state.kind === "playing" && state.waiting && (
        <p role="status" className="text-xs text-secondary">The call&apos;s audio is loaded. Press play to hear it.</p>
      )}
      {(state.kind === "playing" || state.kind === "starting" || state.kind === "waiting") && state.busy && <p role="status" className="text-xs text-secondary">{BUSY_LINE}</p>}
      {state.kind === "playing" && state.stalled && <p role="status" className="text-xs text-secondary">{state.gap ? GAP_LINE : STALL_LINE}</p>}
      {state.kind === "ending" && <p role="status" className="text-xs text-secondary">{state.line} Its last seconds are still playing.</p>}
      {/* C-CI-34 (2027-01-02): once the listen is on the call's record, a short written tip can go to the rep. */}
      {live && (state.kind === "waiting" || state.kind === "playing") && <LiveTipBox sessionId={sessionId} />}
      {state.kind === "stopped" && (
        <p role={state.alert ? "alert" : "status"} className={`text-xs ${state.alert ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
          {state.line}
        </p>
      )}
    </section>
  );
}
