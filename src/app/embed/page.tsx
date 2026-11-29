"use client";

import { useEffect, useState } from "react";

/**
 * A player-only embed of a call (RSS Phase 10b, 0405; Gong F9.14), for a page outside EloState: the recording, nothing
 * else — no transcript, no names. The token is after "#" (never sent to a server) and goes in the request body. It
 * makes no claim about how the call was recorded (D11).
 */
export default function EmbeddedPlayer() {
  const [audio, setAudio] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const token = window.location.hash.slice(1);
    fetch("/api/share", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { audioUrl?: string | null; player?: boolean; error?: string };
        if (!r.ok) return setErr(j.error ?? "This recording isn't available.");
        if (!j.player || !j.audioUrl) return setErr("This link isn't a player.");
        setAudio(j.audioUrl);
      })
      .catch(() => setErr("Couldn't load the recording. Try again."));
  }, []);
  return (
    <main className="min-h-0 bg-base p-2 text-primary">
      {err ? <p className="text-xs text-secondary">{err}</p> : audio ? <audio controls preload="none" src={audio} className="w-full" /> : <p className="text-xs text-muted">Loading…</p>}
    </main>
  );
}
