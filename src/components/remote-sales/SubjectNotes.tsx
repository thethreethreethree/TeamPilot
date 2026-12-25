"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * Notes on a deal or a contact (0464; Gong gaps C-DEAL-09, C-ACCT-18). Everyone who can see the deal or contact reads
 * and adds notes; a note's author can take it off. Append-only: nothing is edited, a correction is a new note. The box
 * says who reads them before anyone types, and that a customer's erasure blanks notes that name them.
 */
type Note = { id: number; body: string; byName: string; at: string; mine: boolean };

export function SubjectNotes({ subject, id }: { subject: "deal" | "contact" | "account"; id: string }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (): Promise<Note[] | null> => {
    setFailed(false);
    try {
      const r = await fetch(`/api/coach/remote/notes?subject=${subject}&id=${id}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { notes?: unknown };
      if (!Array.isArray(j.notes)) throw new Error("shape");
      setNotes(j.notes as Note[]);
      return j.notes as Note[];
    } catch {
      setFailed(true);
      return null;
    }
  }, [subject, id]);
  // A note whose save got no answer and is not in the list read again: Add note waits until the words change, so one
  // more press cannot add it twice (supervisor round 33). A ref latch stops a double click before the re-render.
  const [unsure, setUnsure] = useState<string | null>(null);
  // Whether the no-answer line is the one on screen: another action (Remove, say) can replace it, and the reason must
  // stay on screen whenever Add note is off for it (supervisor round 35). Its "could not be read again" part is worked
  // out from the latest read as it is now, so a Try again that works stops it claiming a failed read (cross-exam round
  // 36, D5).
  const [heldLineOn, setHeldLineOn] = useState(false);
  const held = unsure !== null && draft.trim() === unsure;
  const shownErr =
    err ??
    (heldLineOn
      ? failed
        ? "The server did not answer, so this note may have gone through, and the notes could not be read again. Change the words to add it again."
        : "The server did not answer, so this note may have gone through. Check the notes below, then change the words to add it again."
      : null);
  const writingRef = useRef(false);
  useEffect(() => {
    setNotes(null);
    void load();
  }, [load]);

  const send = async (payload: Record<string, unknown>): Promise<{ ok: boolean; unknown: boolean; read: Note[] | null }> => {
    setBusy(true);
    setErr(null);
    setHeldLineOn(false);
    try {
      // sendJson (review 2026-12-20): a dropped connection is a message, not an unhandled rejection that showed nothing.
      const r = await sendJson("/api/coach/remote/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = r.j as { error?: string };
      if (!r.ok) {
        const read = r.unknown ? await load() : null;
        setErr(j.error ?? "Couldn't save that.");
        return { ok: false, unknown: r.unknown, read };
      }
      return { ok: true, unknown: false, read: await load() };
    } finally {
      setBusy(false);
    }
  };
  const write = async (body: string) => {
    if (held || writingRef.current) return;
    writingRef.current = true;
    const mine = (list: Note[] | null) => (list ?? []).filter((n) => n.mine && n.body.trim() === body).length;
    const before = mine(notes);
    // Only a box still holding the note sent is cleared: words typed while it saved stay (supervisor round 33).
    const clearSent = () => {
      setUnsure(null);
      setDraft((d) => (d.trim() === body ? "" : d));
    };
    try {
      const r = await send({ action: "write", subject, id, body });
      if (r.ok) return clearSent();
      if (!r.unknown) return;
      if (r.read && mine(r.read) > before) {
        setErr(null);
        return clearSent();
      }
      setErr(null);
      setUnsure(body);
      setHeldLineOn(true);
    } finally {
      writingRef.current = false;
    }
  };
  const who = subject === "deal" ? "this deal" : subject === "account" ? "this account" : "this contact";

  return (
    <div className="space-y-2 text-xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const body = draft.trim();
          if (body) void write(body);
        }}
        className="space-y-1"
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          maxLength={2000}
          rows={3}
          aria-label={`Note on ${who}`}
          placeholder={`Add a note on ${who}`}
          className="w-full rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary"
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] text-muted">Everyone who can see {who} reads its notes. A customer&apos;s erasure blanks notes that name them.</p>
          <button type="submit" disabled={busy || held || !draft.trim()} className="rounded-lg bg-brand px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
            {busy ? "Saving…" : "Add note"}
          </button>
        </div>
        {shownErr && <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">{shownErr}</p>}
        {held && !(err === null && heldLineOn) && (
          <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
            This note may have gone through already. Check the notes below, then change the words to add it again.
          </p>
        )}
      </form>
      {failed && notes !== null && (
        <LoadFailedLine onRetry={() => load()} className="text-amber-700 dark:text-amber-300">The last refresh did not finish. What is shown is from the last load and may be out of date.</LoadFailedLine>
      )}
      {failed && notes === null ? (
        <LoadFailedLine onRetry={() => load()} className="text-secondary">Couldn&apos;t load the notes.</LoadFailedLine>
      ) : notes === null ? (
        <p className="flex items-center gap-2 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading notes…</p>
      ) : notes.length === 0 ? (
        <p className="text-secondary">No notes yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-default bg-surface px-2 py-1.5">
              <p className="whitespace-pre-wrap text-primary">{n.body}</p>
              <p className="mt-0.5 flex items-center gap-2 text-[10px] text-muted">
                {n.mine ? "You" : n.byName} · {new Date(n.at).toLocaleString()}
                {n.mine && (
                  <button type="button" disabled={busy} onClick={() => void send({ action: "remove", noteId: n.id })} className="underline-offset-2 hover:text-primary hover:underline">
                    Remove
                  </button>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
