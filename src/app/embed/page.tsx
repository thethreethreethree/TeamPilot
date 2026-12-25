"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * A player-only embed of a call (RSS Phase 10b, 0405; Gong F9.14), for a page outside EloState: the recording, nothing
 * else — no transcript, no name, no date. The token is after "#" (never sent to a server) and goes in the request body.
 * The recording is signed for ten minutes; a page left open longer gets a fresh one when it fails (not a new open).
 * It makes no claim about how the call was recorded (D11). A recording that could not be reached or played offers Try
 * again (2026-12-24 sweep): "Try again" was text with nothing to press, and "Reload the page" reloaded the host's page.
 */
export default function EmbeddedPlayer() {
  const [audio, setAudio] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // A failure Try again can mend (a dropped connection, a recording that would not play), as opposed to a refusal.
  const [retryable, setRetryable] = useState<string | null>(null);
  const refreshed = useRef(0);
  const load = useCallback((refresh: boolean) => {
    const token = window.location.hash.slice(1);
    return fetch("/api/share", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, expect: "player", refresh }) })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { audioUrl?: string | null; player?: boolean; error?: string };
        if (!r.ok) return setErr(j.error ?? "This recording isn't available.");
        if (!j.player || !j.audioUrl) return setErr("This link isn't a player.");
        setRetryable(null);
        setAudio(j.audioUrl);
      })
      .catch(() => setRetryable("Couldn't load the recording. Check your connection."));
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);
  // The signed recording expired (or a network blip): one fresh one per few minutes, then say so.
  const onError = () => {
    const now = Date.now();
    if (now - refreshed.current < 120_000) return setRetryable("Couldn't play the recording.");
    refreshed.current = now;
    void load(true);
  };
  // A fresh recording is a refresh once one was given; before that, the first open is asked again.
  const retry = () => {
    refreshed.current = Date.now();
    return load(audio !== null);
  };
  return (
    <main className="min-h-0 bg-base p-2 text-primary">
      {err ? <p role="alert" className="text-xs text-secondary">{err}</p> : retryable ? <LoadFailedLine onRetry={retry}>{retryable}</LoadFailedLine> : audio ? <audio controls preload="none" src={audio} onError={onError} className="w-full" /> : <p className="text-xs text-muted">Loading…</p>}
    </main>
  );
}
