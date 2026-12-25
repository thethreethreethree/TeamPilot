"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * A call shared with a customer (RSS Phase 10, 0399; Gong F9.11), signed out. Shows what was shared — the call's name
 * and date, its lines (a clip's, never a trimmed one) and, for a whole call, the recording — and nothing else. It makes
 * no claim about how the call was recorded or announced (D11).
 *
 * The recording is signed for ten minutes. A customer reading the lines longer than that pressed play on a dead link
 * and nothing said why (2026-12-15); like the embed player, a failed recording now asks for a fresh one (a refresh is
 * not counted as a new open), at most once per two minutes, and otherwise says so under the player. The lines stay.
 * A recording or a link that could not be reached offers Try again (2026-12-24 sweep): it said to reload the page.
 */
type Shared = { call: { label: string | null; startedAt: string }; clip: { startMs: number; endMs: number } | null; audioUrl: string | null; lines: Array<{ speaker: string; text: string; atMs: number | null }> };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
const post = (refresh: boolean) =>
  fetch("/api/share", {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    // The token is after "#" (never sent to a server, so never in a request log); it goes in the request body.
    body: JSON.stringify({ token: window.location.hash.slice(1), expect: "link", ...(refresh ? { refresh: true } : {}) }),
  });

export default function SharedCallPage() {
  const [data, setData] = useState<Shared | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [audioErr, setAudioErr] = useState<string | null>(null);
  const [openFailed, setOpenFailed] = useState(false);
  const refreshed = useRef(0);

  // Opening the link: a refusal (expired, revoked) is said as the server says it; a connection that failed offers Try again.
  const open = useCallback(
    () =>
      post(false)
        .then(async (r) => {
          const j = (await r.json().catch(() => ({}))) as Shared & { error?: string };
          if (!r.ok) setErr(j.error ?? "This link isn't available.");
          else setData(j); // the opened call replaces the failure line
        })
        .catch(() => setOpenFailed(true)),
    [],
  );
  useEffect(() => {
    void open();
  }, [open]);

  // A fresh recording, marked as a refresh (not a new open). Asked when playing fails, and by Try again.
  const freshRecording = useCallback(() => {
    refreshed.current = Date.now();
    return post(true)
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as Partial<Shared> & { error?: string };
        if (!r.ok || !j.audioUrl) return setAudioErr(j.error ?? "Couldn't play the recording.");
        setAudioErr(null);
        setData((d) => (d ? { ...d, audioUrl: j.audioUrl ?? null } : d));
      })
      .catch(() => setAudioErr("Couldn't reach the recording. Check your connection."));
  }, []);
  const onAudioError = useCallback(() => {
    if (Date.now() - refreshed.current < 120_000) {
      setAudioErr("Couldn't play the recording.");
      return;
    }
    void freshRecording();
  }, [freshRecording]);

  return (
    <main className="mx-auto min-h-screen max-w-2xl bg-base px-4 py-8 text-primary">
      {err ? (
        <p role="alert" className="rounded-xl border border-default bg-surface p-4 text-sm text-secondary">{err}</p>
      ) : !data && openFailed ? (
        <LoadFailedLine onRetry={open} className="rounded-xl border border-default bg-surface p-4 text-sm text-secondary">
          Couldn&apos;t open the link. Check your connection.
        </LoadFailedLine>
      ) : !data ? (
        <p className="text-sm text-muted">Opening…</p>
      ) : (
        <article className="space-y-4">
          <header>
            <h1 className="text-lg font-semibold">{data.call.label ?? "A call"}</h1>
            <p className="text-xs text-muted">
              {new Date(data.call.startedAt).toLocaleDateString()}
              {data.clip ? ` · part of the call, ${mmss(data.clip.startMs)}–${mmss(data.clip.endMs)}` : ""}
            </p>
          </header>
          {data.audioUrl && <audio controls preload="none" src={data.audioUrl} onError={onAudioError} aria-label="Call recording" className="w-full" />}
          {audioErr && <LoadFailedLine onRetry={freshRecording}>{audioErr}</LoadFailedLine>}
          <ol className="space-y-2 text-sm">
            {data.lines.map((l, i) => (
              <li key={i} className="leading-relaxed">
                <span className="mr-2 text-xs text-muted">{l.atMs !== null ? mmss(l.atMs) : ""} {l.speaker === "rep" ? "Rep" : l.speaker === "customer" ? "Customer" : "Speaker"}</span>
                {l.text}
              </li>
            ))}
          </ol>
        </article>
      )}
    </main>
  );
}
