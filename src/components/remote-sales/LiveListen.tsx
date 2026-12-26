"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Headphones } from "lucide-react";

/**
 * Listen in on a live call (C-CI-34, 2026-12-26), about 15 seconds behind it. The rep's recorder uploads a chunk of
 * audio every 15 seconds; this plays them in order through Media Source as they arrive, starting near the newest, and
 * checks for more every 5 seconds. Shown to someone watching another rep's live remote call; the route decides whether
 * they may hear it, as the call's own read decides whether they may see its transcript.
 */
type State =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "playing"; waiting: boolean }
  | { kind: "stopped"; line: string; alert: boolean };

const POLL_MS = 5_000;
// Polls in a row that fail before listening stops and says so (a passing blip is retried quietly).
const MAX_MISSES = 3;
// How far behind the newest audio received playback starts.
const EDGE_S = 2;
// Audio more than this far behind what plays is dropped from the buffer: a browser holds only a few minutes of audio
// (Chrome about 12 MB), and a long call would otherwise stop with the buffer full.
const KEEP_S = 30;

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
    act();
  });

export function LiveListen({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Everything a listening run owns, so Stop, an unmount or a restart tears down exactly that run.
  const run = useRef<{ id: number; ms: MediaSource | null; sb: SourceBuffer | null; url: string | null; next: number; timer: ReturnType<typeof setTimeout> | null; misses: number; type: string; started: boolean } | null>(null);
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

  const stop = useCallback((line: string, alert: boolean) => {
    teardown();
    setState({ kind: "stopped", line, alert });
  }, [teardown]);

  // A refusal the route explains (ended, cut, not accessible) stops listening with its sentence.
  const refusal = async (r: Response): Promise<string> => {
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    if (r.status === 401) return "Your sign-in has ended. Sign in again to listen.";
    return j.error ?? "Couldn't listen to this call.";
  };

  const append = useCallback(async (sb: SourceBuffer, bytes: ArrayBuffer, started: boolean) => {
    await settle(sb, () => sb.appendBuffer(bytes));
    // Drop what is long past: behind what plays once playing, behind the newest audio while catching up to it.
    if (sb.buffered.length === 0) return;
    const from = sb.buffered.start(0);
    const until = (started ? audioRef.current?.currentTime ?? 0 : sb.buffered.end(sb.buffered.length - 1)) - KEEP_S;
    if (until > from + KEEP_S) await settle(sb, () => sb.remove(from, until));
  }, []);

  // A fresh Media Source for a recording that starts at chunk `from`, whose first chunk is already read.
  const open = useCallback(async (id: number, type: string, from: number, first: ArrayBuffer): Promise<boolean> => {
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
    r.next = from + 1;
    return true;
  }, [append]);

  const tick = useCallback(async (id: number) => {
    const r = run.current;
    if (!r || r.id !== id) return;
    try {
      const head = await fetch(base, { cache: "no-store" });
      if (run.current?.id !== id) return;
      if (!head.ok) {
        if (head.status >= 500) throw new Error("unavailable");
        return stop(await refusal(head), head.status !== 409);
      }
      const { chunks } = (await head.json()) as { chunks?: number };
      for (let seq = r.next; seq < (chunks ?? 0); seq++) {
        const c = await fetch(`${base}?seq=${seq}`, { cache: "no-store" });
        if (run.current?.id !== id) return;
        if (!c.ok) {
          if (c.status >= 500 || c.status === 404) throw new Error("unavailable");
          return stop(await refusal(c), c.status !== 409);
        }
        const bytes = await c.arrayBuffer();
        if (run.current?.id !== id) return;
        if (c.headers.get("X-Recording-Start") === "1") {
          // The rep's recorder restarted (a phone lock, a dropped microphone): its audio starts afresh here.
          if (!(await open(id, r.type, seq, bytes))) return;
        } else {
          await append(r.sb!, bytes, r.started);
          r.next = seq + 1;
        }
      }
      r.misses = 0;
      const a = audioRef.current;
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
        setState((s) => (s.kind === "playing" && s.waiting ? s : { kind: "playing", waiting: false }));
        r.timer = setTimeout(() => void tick(id), POLL_MS);
      }
    } catch {
      if (run.current?.id !== id) return;
      r.misses += 1;
      if (r.misses >= MAX_MISSES) return stop("Listening stopped: the call's audio couldn't be reached. Listen again to retry.", true);
      r.timer = setTimeout(() => void tick(id), POLL_MS);
    }
  }, [append, base, open, stop]);

  const start = async () => {
    teardown();
    const id = ++runId.current;
    setState({ kind: "starting" });
    run.current = { id, ms: null, sb: null, url: null, next: 0, timer: null, misses: 0, type: "", started: false };
    try {
      const head = await fetch(base, { cache: "no-store" });
      if (run.current?.id !== id) return;
      if (!head.ok) return stop(await refusal(head), head.status !== 409);
      const { chunks } = (await head.json()) as { chunks?: number };
      if (!chunks) {
        // Nothing stored yet (the first 15 seconds are not saved): check again shortly.
        setState({ kind: "playing", waiting: true });
        run.current!.timer = setTimeout(() => void start(), POLL_MS);
        return;
      }
      const first = await fetch(`${base}?seq=0`, { cache: "no-store" });
      if (run.current?.id !== id) return;
      if (!first.ok) return stop(await refusal(first), first.status !== 409);
      const type = mediaTypeFor(first.headers.get("Content-Type") ?? "audio/webm");
      const MS = typeof window !== "undefined" ? window.MediaSource : undefined;
      if (!MS || !MS.isTypeSupported(type)) {
        return stop("This browser can't play the call while it is live. Its recording plays on this page once the call ends.", false);
      }
      run.current!.type = type;
      if (!(await open(id, type, 0, await first.arrayBuffer()))) return;
      await tick(id);
    } catch {
      if (run.current?.id === id) stop("Couldn't start listening. Listen again to retry.", true);
    }
  };

  const listening = state.kind === "starting" || state.kind === "playing";
  return (
    <section aria-label="Listen in" className="rounded-2xl border border-default bg-base p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Headphones className="h-4 w-4 text-secondary" aria-hidden />
        <p className="text-sm font-semibold text-primary">Listen in</p>
        <p className="text-xs text-muted">About 15 seconds behind the call. You only listen: nobody on the call hears you.</p>
        {listening ? (
          <button type="button" onClick={() => stop("Stopped listening.", false)} className="ml-auto rounded-lg border border-default px-2.5 py-1 text-xs text-primary">
            Stop
          </button>
        ) : (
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
        className="w-full"
      />
      {state.kind === "starting" && <p role="status" className="text-xs text-secondary">Connecting to the call…</p>}
      {state.kind === "playing" && state.waiting && (
        <p role="status" className="text-xs text-secondary">Waiting for the call&apos;s audio. If nothing plays, press play.</p>
      )}
      {state.kind === "stopped" && (
        <p role={state.alert ? "alert" : "status"} className={`text-xs ${state.alert ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>
          {state.line}
        </p>
      )}
    </section>
  );
}
