"use client";

import { useEffect, useState } from "react";

/**
 * A call shared with a customer (RSS Phase 10, 0399; Gong F9.11), signed out. Shows what was shared — the call's name
 * and date, its lines (a clip's, never a trimmed one) and, for a whole call, the recording — and nothing else. It makes
 * no claim about how the call was recorded or announced (D11).
 */
type Shared = { call: { label: string | null; startedAt: string }; clip: { startMs: number; endMs: number } | null; audioUrl: string | null; lines: Array<{ speaker: string; text: string; atMs: number | null }> };
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

export default function SharedCallPage() {
  const [data, setData] = useState<Shared | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    // The token is after "#" (never sent to a server, so never in a request log); it goes in the request body.
    const token = window.location.hash.slice(1);
    fetch("/api/share", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, expect: "link" }) })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as Shared & { error?: string };
        if (!r.ok) setErr(j.error ?? "This link isn't available.");
        else setData(j);
      })
      .catch(() => setErr("Couldn't open the link. Try again."));
  }, []);
  return (
    <main className="mx-auto min-h-screen max-w-2xl bg-base px-4 py-8 text-primary">
      {err ? (
        <p className="rounded-xl border border-default bg-surface p-4 text-sm text-secondary">{err}</p>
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
          {data.audioUrl && <audio controls preload="none" src={data.audioUrl} className="w-full" />}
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
