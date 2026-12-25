"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, StickyNote } from "lucide-react";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * The rep's notes on a call (2026-11-23; 0316; Gong F9.20). The call's rep writes during or after the call; a note
 * taken live is stamped with the moment in the call and plays from there. The box says who can read notes before
 * anyone types (founder picker: the rep and their managers). Append-only: a correction is a new note.
 */
type Note = { id: number; atMs: number | null; body: string; authorName: string | null; createdAt: string };
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function CallNotes({ sessionId, onSeek }: { sessionId: string; onSeek?: (seconds: number) => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [notReady, setNotReady] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (): Promise<Note[] | null> => {
    setFailed(false);
    try {
      const r = await fetch(`/api/coach/sales-session/${sessionId}/notes`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { canWrite: boolean; notes: Note[]; notReady?: string };
      setNotes(j.notes);
      setCanWrite(j.canWrite);
      setNotReady(j.notReady ?? null);
      return j.notes;
    } catch {
      setFailed(true);
      return null;
    }
  }, [sessionId]);
  // A note whose save got no answer and is not in the list read again: Add note waits until the words change, so one
  // more press cannot save it twice (supervisor round 33). A ref latch stops a double click before the re-render.
  const [unsure, setUnsure] = useState<string | null>(null);
  // Whether the no-answer line is the one on screen. Its "could not be read again" part is worked out from the latest
  // read as it is now, so a Try again that works stops it claiming a failed read (cross-exam round 36, D5). When
  // another message takes its place, the reason stays on screen in the standing line (supervisor round 35).
  const [heldLineOn, setHeldLineOn] = useState(false);
  const held = unsure !== null && draft.trim() === unsure;
  const shownErr =
    err ??
    (heldLineOn
      ? failed
        ? "The server did not answer, so this note may have gone through, and the notes could not be read again. Change the words to save it again."
        : "The server did not answer, so this note may have gone through. Check the notes above, then change the words to save it again."
      : null);
  const savingRef = useRef(false);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    const body = draft.trim();
    if (!body || held || savingRef.current) return;
    savingRef.current = true;
    const before = (notes ?? []).filter((n) => n.body.trim() === body).length;
    // Only a box still holding the note sent is cleared: a second note typed while this one saved stays (supervisor
    // round 33).
    const clearSent = () => {
      setUnsure(null);
      setDraft((d) => (d.trim() === body ? "" : d));
    };
    setBusy(true);
    setErr(null);
    setHeldLineOn(false);
    try {
      const r = await sendJson(`/api/coach/sales-session/${sessionId}/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const j = r.j as { error?: string };
      // No answer: the note may have been saved. The notes are read again: a new copy means it was, and the box clears;
      // otherwise the words stay and are held until they change.
      if (r.unknown) {
        const read = await load();
        if (read && read.filter((n) => n.body.trim() === body).length > before) return clearSent();
        setUnsure(body);
        setHeldLineOn(true);
        return;
      }
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the note.");
      clearSent();
      await load();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the note."));
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  if (notReady) return null;
  // Only a failed FIRST read replaces the panel. A re-read after a save (above all one that got no answer, when the
  // connection is often still down) keeps the notes, the draft and the "may have gone through" line on screen with a
  // notice, so the person is not shown a bare failure and invited to post the note twice (cross-exam round 27).
  if (failed && !notes)
    return (
      <LoadFailedLine onRetry={() => load()} className="rounded-xl border border-default bg-surface p-3 text-xs text-muted">
        Couldn&apos;t load the notes on this call.
      </LoadFailedLine>
    );
  if (!notes) return null;
  if (!canWrite && notes.length === 0) return null;
  return (
    <section aria-label="Call notes" className="rounded-xl border border-default bg-surface p-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <StickyNote className="h-4 w-4 text-brand" aria-hidden /> Notes
      </h3>
      {failed && (
        <LoadFailedLine onRetry={() => load()} className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          The last refresh of the notes did not finish. What is shown is from the last load and may be out of date.
        </LoadFailedLine>
      )}
      {notes.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {notes.map((n) => (
            <li key={n.id} className="text-sm">
              {n.atMs !== null && onSeek ? (
                <button type="button" onClick={() => onSeek(n.atMs! / 1000)} aria-label={`Play from ${clock(n.atMs)}`} className="mr-2 text-xs tabular-nums text-muted hover:text-primary">
                  {clock(n.atMs)}
                </button>
              ) : n.atMs !== null ? (
                <span className="mr-2 text-xs tabular-nums text-muted">{clock(n.atMs)}</span>
              ) : null}
              <span className="whitespace-pre-wrap text-secondary">{n.body}</span>
              <span className="ml-2 text-[11px] text-muted">
                {n.authorName ?? ""} · {new Date(n.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <div className="mt-2 space-y-1">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            maxLength={2000}
            rows={2}
            placeholder="Jot something down — during the call it's stamped with the moment"
            aria-label="New note"
            className="w-full rounded-lg border border-default bg-base px-2 py-1.5 text-sm text-primary"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || held || !draft.trim()} onClick={() => void save()} className="inline-flex items-center gap-1 rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />} Add note
            </button>
            <span className="text-[11px] text-muted">Your managers can read your notes on this call. Long numbers are removed.</span>
          </div>
          {shownErr && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{shownErr}</p>}
          {held && !(err === null && heldLineOn) && (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              This note may have gone through already. Check the notes above, then change the words to save it again.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
