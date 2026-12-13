"use client";

import { useEffect, useState } from "react";

/**
 * A library item's words, under its player (founder revision 2026-12-13: "how does John answer 'I'm not interested'…
 * jumping to the clip with its transcript"). Read from /api/coach/remote/library/[itemId]/transcript, which applies the
 * same rule as playing it; a clip shows only the lines spoken inside it. Opened on demand, or already open when the
 * item is the one a link pointed at.
 */
type Line = { speaker: "rep" | "customer" | "unknown"; text: string; atMs: number | null };
type Wire = { clip: { startMs: number; endMs: number } | null; lines: Line[]; untimed: number; cutOut: number };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const WHO: Record<Line["speaker"], string> = { rep: "Rep", customer: "Customer", unknown: "Speaker" };

export function LibraryTranscript({ itemId, repName, defaultOpen = false }: { itemId: string; repName: string | null; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [wire, setWire] = useState<Wire | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open || wire) return;
    let live = true;
    setFailed(false);
    fetch(`/api/coach/remote/library/${itemId}/transcript`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const w = (await r.json()) as Partial<Wire>;
        // A malformed answer is a failed load, never a crash of the library around it.
        if (!Array.isArray(w.lines)) throw new Error("bad shape");
        return { clip: w.clip ?? null, lines: w.lines, untimed: Number(w.untimed) || 0, cutOut: Number(w.cutOut) || 0 } as Wire;
      })
      .then((w) => { if (live) setWire(w); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, wire, itemId]);

  return (
    <div className="mt-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="text-brand hover:underline">
        {open ? "Hide transcript" : "Transcript"}
      </button>
      {open && (
        <div className="mt-1.5 max-h-72 space-y-1 overflow-y-auto rounded-lg border border-default bg-base p-2">
          {!wire && !failed && <p className="text-muted">Loading…</p>}
          {failed && <p role="alert" className="text-amber-700 dark:text-amber-400">The transcript couldn&apos;t be loaded.</p>}
          {wire && wire.lines.length === 0 && (
            <p className="text-muted">{wire.clip ? "No timed lines fall inside this clip." : "No transcript for this call."}</p>
          )}
          {wire?.lines.map((l, n) => (
            <p key={n} className="leading-snug">
              {l.atMs !== null && <span className="mr-1.5 tabular-nums text-muted">{mmss(l.atMs)}</span>}
              <span className={`font-semibold ${l.speaker === "rep" ? "text-brand" : "text-secondary"}`}>{l.speaker === "rep" && repName ? repName : WHO[l.speaker]}:</span>{" "}
              <span className="text-primary">{l.text}</span>
            </p>
          ))}
          {wire && wire.cutOut > 0 && <p className="text-muted">Part of this call was cut by a manager and isn&apos;t shown.</p>}
          {wire && wire.untimed > 0 && <p className="text-muted">{wire.untimed} {wire.untimed === 1 ? "line has" : "lines have"} no time, so {wire.untimed === 1 ? "it isn't" : "they aren't"} shown.</p>}
        </div>
      )}
    </div>
  );
}
