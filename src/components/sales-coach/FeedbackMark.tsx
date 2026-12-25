"use client";

import { useEffect, useState } from "react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { Handshake, Loader2 } from "lucide-react";
import { errorText } from "@/lib/http/errorText";

/**
 * Feedback given in person, on a finished phone/video call (RSS Phase 14a, 0415; Gong F16.3).
 *
 * A manager over the rep can say they coached this call face to face (a 1:1, a ride-along), so it counts as feedback
 * like a comment does and answers an open request; they can take their mark back. The rep sees that it was marked.
 * Nobody else sees anything. Before migration 0415, or for a viewer with nothing to show, this renders nothing.
 */
type Mark = { managerId: string; at: string };
type Wire = { available: false } | { available: true; canMark: boolean; mine: boolean; viewerId: string; marks: Mark[] };

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function FeedbackMark({ sessionId }: { sessionId: string }) {
  const [wire, setWire] = useState<Wire | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const url = `/api/coach/remote/${encodeURIComponent(sessionId)}/feedback-mark`;

  useEffect(() => {
    let live = true;
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        // A failed read (5xx / network) is said (review 2026-12-21): the vanished panel took the manager's "Mark coached
        // in person" with it. 401/403/404 stay silent, the page's own states. FollowThroughPanel's rule.
        if (r.status >= 500) throw new Error(String(r.status));
        return r.ok ? ((await r.json()) as Wire) : null;
      })
      .then((w) => live && w && setWire(w))
      .catch(() => live && setReadFailed(true));
    return () => {
      live = false;
    };
  }, [url, attempt]);

  if (!wire)
    return readFailed ? (
      <LoadFailedLine
        onRetry={() => {
          setReadFailed(false);
          setAttempt((n) => n + 1);
        }}
      >
        Couldn&apos;t load in-person feedback for this call.
      </LoadFailedLine>
    ) : null;
  if (!wire.available) return null;
  const myMark = wire.marks.find((m) => m.managerId === wire.viewerId) ?? null;
  if (!wire.canMark && !(wire.mine && wire.marks.length)) return null;

  const save = async (withdraw: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(withdraw ? { withdraw: true } : {}) });
      const j = (await r.json().catch(() => ({}))) as { marks?: Mark[]; error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't save that.");
      if (j.marks) setWire({ ...wire, marks: j.marks });
      else setWire({ ...wire, marks: withdraw ? wire.marks.filter((m) => m.managerId !== wire.viewerId) : [...wire.marks, { managerId: wire.viewerId, at: new Date().toISOString() }] });
    } catch (e) {
      setErr(errorText(e, "Couldn't save that."));
    } finally {
      setBusy(false);
    }
  };

  if (wire.mine) {
    const latest = [...wire.marks].sort((a, b) => b.at.localeCompare(a.at))[0]!;
    return (
      <section className="rounded-2xl border border-default bg-base p-4" aria-label="Feedback given in person">
        <p className="flex items-center gap-1.5 text-xs text-secondary">
          <Handshake className="h-3.5 w-3.5 text-brand" aria-hidden />
          <span>
            <span className="font-semibold text-primary">Coached in person.</span> Your manager marked feedback on this call as given face to face ({when(latest.at)}).
          </span>
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-default bg-base p-4 space-y-1.5" aria-label="Feedback given in person">
      {myMark ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          <Handshake className="h-3.5 w-3.5 text-brand" aria-hidden />
          <span>
            <span className="font-semibold text-primary">You gave feedback in person</span> on {when(myMark.at)}. It counts as feedback on this call.
          </span>
          <button type="button" disabled={busy} onClick={() => void save(true)} className="text-[11px] text-muted underline-offset-2 hover:text-primary hover:underline disabled:opacity-50">
            Take it back
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void save(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-default px-3 py-1.5 text-xs font-medium text-primary hover:bg-surface-raised disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Handshake className="h-3.5 w-3.5" aria-hidden />}
            Mark feedback given in person
          </button>
          <span className="text-[11px] text-muted">For coaching that happened face to face — a 1:1 or a ride-along. It counts like a comment.</span>
        </div>
      )}
      {err && <p className="text-xs text-amber-700 dark:text-amber-300" role="alert">{err}</p>}
    </section>
  );
}
