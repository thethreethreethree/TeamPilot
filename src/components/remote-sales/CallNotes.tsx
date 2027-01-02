"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, StickyNote } from "lucide-react";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";

const ERASED_LINE = "This call was erased at a customer's request, so nothing can be added to it.";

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
  const [erasedLine, setErasedLine] = useState<string | null>(null);

  const load = useCallback(async (): Promise<Note[] | null> => {
    setFailed(false);
    try {
      const r = await fetch(`/api/coach/sales-session/${sessionId}/notes`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { canWrite: boolean; notes: Note[]; notReady?: string; erased?: boolean };
      setNotes(j.notes);
      setCanWrite(j.canWrite);
      setNotReady(j.notReady ?? null);
      // Erased at a customer's request (perhaps while a save got no answer): the reason is shown and a typed note stays
      // on screen (cross-exam round 72).
      if (j.erased) setErasedLine(ERASED_LINE);
      return j.notes;
    } catch {
      setFailed(true);
      return null;
    }
  }, [sessionId]);
  // A note whose save got no answer (supervisor round 33). The notes are read again: "absent" (the read worked and does
  // not show it) offers Add note again anyway; "failed" keeps Add note off until Try again reads them (sweep
  // 2026-12-25: the only way out was to change the words, and the person may want the same words). `before`: the ids
  // listed before the press. `still`: a Try again whose read failed again. A ref latch stops a double click.
  const [unsure, setUnsure] = useState<{ body: string; before: Set<number>; read: "absent" | "failed"; still: boolean } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const held = unsure !== null && draft.trim() === unsure.body;
  const shut = held && unsure?.read === "failed";
  const savingRef = useRef(false);
  const retryingRef = useRef(false);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    void load();
  }, [load]);

  // Only a box still holding the note sent is cleared: a second note typed while this one saved stays (supervisor
  // round 33).
  const clearSent = (body: string) => {
    setUnsure(null);
    setDraft((d) => (d.trim() === body ? "" : d));
  };
  // What a read that worked says about a note whose save got no answer: a note with these words that was not listed
  // before the press is this one; one listed before is not (sweep 2026-12-25).
  const settle = (h: { body: string; before: Set<number> }, read: Note[]) => {
    if (read.some((n) => !h.before.has(n.id) && n.body.trim() === h.body)) {
      clearSent(h.body);
      return setInfo("The server did not answer, but the note was saved. It is in the notes above.");
    }
    setUnsure({ ...h, read: "absent", still: false });
  };
  const recheck = async () => {
    const h = unsure;
    if (!h || retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(true);
    try {
      const read = await load();
      if (!read) return setUnsure({ ...h, still: true });
      settle(h, read);
    } finally {
      retryingRef.current = false;
      setRetrying(false);
    }
  };

  const save = async () => {
    const body = draft.trim();
    if (!body || shut || savingRef.current) return;
    savingRef.current = true;
    const before = new Set((notes ?? []).map((n) => n.id));
    setBusy(true);
    setErr(null);
    setInfo(null);
    try {
      const r = await sendJson(`/api/coach/sales-session/${sessionId}/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const j = r.j as { error?: string };
      // No answer: the note may have been saved. The notes are read again: a new copy means it was, and the box clears;
      // otherwise the words stay, and Add note waits for a read that worked before it offers to save them again.
      if (r.unknown) {
        const read = await load();
        if (!read) return setUnsure({ body, before, read: "failed", still: false });
        return settle({ body, before }, read);
      }
      // Erased at a customer's request meanwhile: the note can never be saved, so Add note goes and the words stay on
      // screen with the reason (supervisor round 71).
      if (r.status === 410 && (r.j as { erased?: boolean } | null)?.erased) {
        setCanWrite(false);
        setErasedLine(j.error ?? ERASED_LINE);
        // The erasure also deleted the notes already on it: they are read again (supervisor round 72).
        await load();
        return;
      }
      if (!r.ok) throw new Error(j.error ?? "Couldn't save the note.");
      clearSent(body);
      await load();
    } catch (e) {
      setErr(errorText(e, "Couldn't save the note."));
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };
  const heldLine =
    !held || !unsure
      ? null
      : unsure.read === "absent"
        ? "The server did not answer, and the notes read again do not show this note, so it probably did not go through. Press Add note again anyway to save it."
        : "The server did not answer, so this note may have gone through, and the notes could not be read again. Add note waits until Try again reads them, so it is not saved twice." +
            (unsure.still ? " It still did not load." : "");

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
  if (!canWrite && notes.length === 0 && !erasedLine) return null;
  return (
    <section aria-label="Call notes" className="rounded-xl border border-default bg-surface p-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-primary">
        <StickyNote className="h-4 w-4 text-brand" aria-hidden /> Notes
      </h3>
      {failed && !shut && (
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
      {erasedLine && (
        <p role="status" className="mt-2 text-xs text-secondary">
          {erasedLine}
        </p>
      )}
      {erasedLine && draft.trim() && (
        <p aria-label="Note not saved" className="mt-1 whitespace-pre-wrap rounded-lg border border-default bg-base px-2 py-1.5 text-sm text-muted">
          <span className="font-semibold">Not saved: </span>
          {draft}
        </p>
      )}
      {canWrite && !erasedLine && (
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
            <button type="button" disabled={busy || shut || !draft.trim()} onClick={() => void save()} className="inline-flex items-center gap-1 rounded-lg bg-ember-400 px-3 py-1 text-xs font-semibold text-ink-950 disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />} {held && !shut ? "Add note again anyway" : "Add note"}
            </button>
            <span className="text-[11px] text-muted">Your managers can read your notes on this call. Long numbers are removed.</span>
          </div>
          {err && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{err}</p>}
          {heldLine && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
              <span>{heldLine}</span>
              {shut && (
                <button type="button" disabled={retrying} onClick={() => void recheck()} className="rounded-lg border border-default px-2 py-0.5 text-primary disabled:opacity-60">
                  {retrying ? "Trying…" : "Try again"}
                </button>
              )}
            </p>
          )}
          {info && !heldLine && <p role="status" className="text-xs text-secondary">{info}</p>}
        </div>
      )}
    </section>
  );
}
