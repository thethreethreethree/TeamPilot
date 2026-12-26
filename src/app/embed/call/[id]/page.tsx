"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * A call embedded in an internal page (RSS Phase 10b, 0405; Gong F9.14): plays for someone signed in to EloState who
 * may see the call. A browser doesn't send the EloState sign-in to a frame inside another site, so there it says so
 * and offers to open the call — nothing about the call shows until the viewer is let in.
 */
type Call = { call: { label: string | null; startedAt: string }; audioUrl: string | null; lines: Array<{ speaker: string; text: string; atMs: number | null }>; openUrl: string };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

export default function EmbeddedCall({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<Call | null>(null);
  const [state, setState] = useState<{ kind: "loading" } | { kind: "signin" } | { kind: "message"; text: string } | { kind: "unreached" }>({ kind: "loading" });
  const refreshed = useRef(0);
  const load = useCallback(() => {
    return fetch(`/api/embed/call/${encodeURIComponent(id)}`, { cache: "no-store", credentials: "include" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as Call & { error?: string };
        if (r.status === 401) return setState({ kind: "signin" });
        if (!r.ok) return setState({ kind: "message", text: j.error ?? "This call isn't available to you." });
        setData(j);
      })
      // No answer: a Try again that reads the call again, in place (sweep 2026-12-26). The line used to say "Try again"
      // with nothing to press, inside a frame where reloading is not something a viewer can easily do.
      .catch(() => setState({ kind: "unreached" }));
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  // The signed recording lasts ten minutes; a page left open longer reloads it once (review 2026-11-30).
  const onAudioError = () => {
    if (Date.now() - refreshed.current < 120_000) return;
    refreshed.current = Date.now();
    void load();
  };
  const open = `/dashboard/remote-sales/calls/${encodeURIComponent(id)}`;
  if (!data) {
    return (
      <main className="bg-base p-3 text-primary">
        {state.kind === "loading" ? (
          <p className="text-xs text-muted">Loading…</p>
        ) : state.kind === "unreached" ? (
          <div className="space-y-2 text-sm">
            <LoadFailedLine onRetry={load} className="text-sm text-secondary">Couldn&apos;t open the call.</LoadFailedLine>
            <a href={open} target="_blank" rel="noopener noreferrer" className="inline-block rounded-lg border border-default bg-surface px-3 py-1.5 text-xs text-primary underline-offset-2 hover:underline">
              Open this call in EloState
            </a>
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <p className="text-secondary">{state.kind === "signin" ? "Sign in to EloState to play this call here, or open it in EloState." : state.text}</p>
            <a href={open} target="_blank" rel="noopener noreferrer" className="inline-block rounded-lg border border-default bg-surface px-3 py-1.5 text-xs text-primary underline-offset-2 hover:underline">
              Open this call in EloState
            </a>
          </div>
        )}
      </main>
    );
  }
  return (
    <main className="space-y-3 bg-base p-3 text-primary">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-sm font-semibold">{data.call.label ?? "A call"}</h1>
        <a href={data.openUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-brand hover:underline">
          Open in EloState
        </a>
      </header>
      <p className="text-xs text-muted">{new Date(data.call.startedAt).toLocaleDateString()}</p>
      {data.audioUrl ? <audio controls preload="none" src={data.audioUrl} onError={onAudioError} className="w-full" /> : <p className="text-xs text-muted">The recording plays on the call&apos;s own page (part of it is trimmed, or there is none).</p>}
      <ol className="max-h-80 space-y-1.5 overflow-y-auto text-sm">
        {data.lines.map((l, i) => (
          <li key={i} className="leading-relaxed">
            <span className="mr-2 text-xs text-muted">{l.atMs !== null ? mmss(l.atMs) : ""} {l.speaker === "rep" ? "Rep" : l.speaker === "customer" ? "Customer" : "Speaker"}</span>
            {l.text}
          </li>
        ))}
      </ol>
    </main>
  );
}
