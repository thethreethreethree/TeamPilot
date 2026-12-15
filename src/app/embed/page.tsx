"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A player-only embed of a call (RSS Phase 10b, 0405; Gong F9.14), for a page outside EloState: the recording, nothing
 * else — no transcript, no name, no date. The token is after "#" (never sent to a server) and goes in the request body.
 * The recording is signed for ten minutes; a page left open longer gets a fresh one when it fails (not a new open).
 * It makes no claim about how the call was recorded (D11).
 */
export default function EmbeddedPlayer() {
  const [audio, setAudio] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const refreshed = useRef(0);
  const load = useCallback((refresh: boolean) => {
    const token = window.location.hash.slice(1);
    return fetch("/api/share", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, expect: "player", refresh }) })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { audioUrl?: string | null; player?: boolean; error?: string };
        if (!r.ok) return setErr(j.error ?? "This recording isn't available.");
        if (!j.player || !j.audioUrl) return setErr("This link isn't a player.");
        setAudio(j.audioUrl);
      })
      .catch(() => setErr("Couldn't load the recording. Try again."));
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);
  // The signed recording expired (or a network blip): one fresh one per few minutes, then say so.
  const onError = () => {
    const now = Date.now();
    if (now - refreshed.current < 120_000) return setErr("Couldn't play the recording. Reload the page to try again.");
    refreshed.current = now;
    void load(true);
  };
  return (
    <main className="min-h-0 bg-base p-2 text-primary">
      {err ? <p role="alert" className="text-xs text-secondary">{err}</p> : audio ? <audio controls preload="none" src={audio} onError={onError} className="w-full" /> : <p className="text-xs text-muted">Loading…</p>}
    </main>
  );
}
